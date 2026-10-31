'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { IceServerConfig, TransferInfo, TransferPhase } from '@text-transfer/shared';
import { parseAck } from '@text-transfer/shared';
import { api, ApiError } from '@/lib/api';
import { createSocket, type AppSocket } from '@/lib/socket';
import { isWebRtcSupported, sendChunks } from '@/lib/webrtc-utils';

export interface SenderState {
  phase: TransferPhase;
  error: string | null;
  transfer: TransferInfo | null;
}

/**
 * Sender-side orchestration:
 *  1. REST: create the transfer (metadata only — text stays in the browser)
 *  2. Socket.IO: join the room and wait for a receiver
 *  3. WebRTC: create the offer, negotiate, open the DataChannel
 *  4. Stream the text directly to the receiver (never via the server)
 */
export function useSenderTransfer() {
  const [state, setState] = useState<SenderState>({
    phase: 'idle',
    error: null,
    transfer: null,
  });

  const socketRef = useRef<AppSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const textRef = useRef<string>('');
  const tokenRef = useRef<string>('');
  const iceRef = useRef<IceServerConfig[]>([
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    {
      urls: [
        'turn:openrelay.metered.ca:80',
        'turn:openrelay.metered.ca:443',
        'turns:openrelay.metered.ca:443?transport=tcp',
      ],
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ]);
  const candidateQueueRef = useRef<RTCIceCandidateInit[]>([]);
  const negotiationLock = useRef(false);

  const setPhase = useCallback(
    (phase: TransferPhase, extra: Partial<SenderState> = {}) =>
      setState((s) => ({ ...s, phase, ...extra })),
    [],
  );

  const teardownPeer = useCallback(() => {
    dcRef.current?.close();
    pcRef.current?.close();
    dcRef.current = null;
    pcRef.current = null;
    negotiationLock.current = false;
  }, []);

  const startNegotiation = useCallback(
    async (socket: AppSocket, token: string) => {
      if (negotiationLock.current) return;
      negotiationLock.current = true;
      teardownPeer();
      candidateQueueRef.current = [];
      setPhase('connecting');

      try {
        const pc = new RTCPeerConnection({ iceServers: iceRef.current });
        pcRef.current = pc;
        const dc = pc.createDataChannel('text-transfer', { ordered: true });
        dcRef.current = dc;

        pc.onicecandidate = (e) => {
          if (e.candidate) {
            socket.emit('webrtc:ice-candidate', { token, candidate: e.candidate.toJSON() });
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'failed') {
            setPhase('error', { error: 'Connection failed. Ask the receiver to try again.' });
          }
        };

        dc.onopen = async () => {
          setPhase('transferring');
          try {
            await sendChunks(dc, textRef.current);
            // Receiver sends an ack after reassembly; the ack handler completes.
          } catch (err) {
            setPhase('error', { error: 'Transfer failed while sending. Please try again.' });
            console.error(err);
          }
        };

        dc.onmessage = (e) => {
          const n = parseAck(typeof e.data === 'string' ? e.data : '');
          if (n === null) return;
          if (n !== textRef.current.length) {
            setPhase('error', { error: 'The receiver could not verify the text. Please retry.' });
            return;
          }
          setPhase('complete');
          socket.emit('transfer:complete', { token });
          // One-time invalidation on the REST side too (belt and braces).
          api.consume(token).catch(() => undefined);
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('webrtc:offer', { token, sdp: offer.sdp ?? '' });
      } catch (err) {
        negotiationLock.current = false;
        setPhase('error', { error: 'Could not start a secure connection. Please try again.' });
        console.error(err);
      }
    },
    [setPhase, teardownPeer],
  );

  const createTransfer = useCallback(
    async (text: string, opts: { ttlSeconds: number; oneTime: boolean }) => {
      if (!isWebRtcSupported()) {
        setPhase('error', { error: 'This browser does not support WebRTC. Try a modern browser.' });
        return;
      }
      setState({ phase: 'creating', error: null, transfer: null });
      try {
        // Fire transfer creation immediately without waiting for config
        const transferPromise = api.createTransfer({
          text,
          ttlSeconds: opts.ttlSeconds,
          oneTime: opts.oneTime,
        });

        // Ensure ICE config is loaded concurrently in the background
        api.config().then((config) => {
          if (config?.iceServers) iceRef.current = config.iceServers;
        }).catch(() => undefined);

        const { transfer } = await transferPromise;
        textRef.current = text;
        tokenRef.current = transfer.token;

        const socket = createSocket();
        socketRef.current = socket;

        socket.on('transfer:receiver-joined', () => {
          setPhase('receiver-connected');
          void startNegotiation(socket, transfer.token);
        });
        socket.on('transfer:receiver-left', () => {
          teardownPeer();
          setPhase('waiting');
        });
        socket.on('webrtc:answer', async ({ sdp }) => {
          try {
            const pc = pcRef.current;
            if (!pc) return;
            await pc.setRemoteDescription({ type: 'answer', sdp });
            const queued = candidateQueueRef.current;
            candidateQueueRef.current = [];
            for (const cand of queued) {
              try {
                await pc.addIceCandidate(cand);
              } catch (err) {
                console.error('drain addIceCandidate failed', err);
              }
            }
          } catch (err) {
            console.error('setRemoteDescription failed', err);
          }
        });
        socket.on('webrtc:ice-candidate', async ({ candidate }) => {
          const pc = pcRef.current;
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(candidate as RTCIceCandidateInit);
            } catch (err) {
              console.error('addIceCandidate failed', err);
            }
          } else {
            candidateQueueRef.current.push(candidate as RTCIceCandidateInit);
          }
        });
        socket.on('transfer:complete', () => {
          teardownPeer();
          setPhase('complete');
        });
        socket.on('transfer:expired', () => setPhase('expired'));
        socket.on('transfer:error', ({ message }) =>
          setPhase('error', { error: message }),
        );
        socket.on('connect', () => {
          socket.emit('transfer:join', { token: transfer.token, role: 'sender' }, (ack) => {
            if (!ack?.ok) {
              setPhase('error', {
                error:
                  ack?.error === 'transfer_expired'
                    ? 'This transfer has expired.'
                    : 'Could not open the transfer session.',
              });
            }
          });
        });
        setState({ phase: 'waiting', error: null, transfer });
      } catch (err) {
        setState({
          phase: 'error',
          error: err instanceof Error ? err.message : 'Could not create the transfer.',
          transfer: null,
        });
      }
    },
    [setPhase, startNegotiation, teardownPeer],
  );

  const reset = useCallback(() => {
    const socket = socketRef.current;
    const token = tokenRef.current;
    if (socket && token) {
      socket.emit('transfer:cancel', { token });
      socket.disconnect();
    }
    socketRef.current = null;
    teardownPeer();
    textRef.current = '';
    setState({ phase: 'idle', error: null, transfer: null });
  }, [teardownPeer]);

  /** Called when the client-side countdown reaches zero. */
  const markExpired = useCallback(() => {
    setState((s) =>
      s.phase === 'complete' ? s : { ...s, phase: 'expired', error: null },
    );
  }, []);

  useEffect(() => {
    return () => {
      socketRef.current?.disconnect();
      teardownPeer();
    };
  }, [teardownPeer]);

  // Fallback poll: detect when transfer is consumed/delivered even if WebRTC/Socket drops
  useEffect(() => {
    if (!state.transfer || state.phase === 'complete' || state.phase === 'expired' || state.phase === 'error') {
      return;
    }
    const token = state.transfer.token;
    const interval = setInterval(async () => {
      try {
        const res = await api.getTransfer(token);
        if (res.transfer.status === 'consumed') {
          teardownPeer();
          setPhase('complete');
        }
      } catch (err) {
        if (err instanceof ApiError && (err.code === 'transfer_consumed' || err.status === 410)) {
          teardownPeer();
          setPhase('complete');
        }
      }
    }, 2000);
    return () => clearInterval(interval);
  }, [state.transfer, state.phase, setPhase, teardownPeer]);

  return { state, createTransfer, reset, markExpired };
}
