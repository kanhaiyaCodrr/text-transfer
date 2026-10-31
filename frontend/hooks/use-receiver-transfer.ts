'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { IceServerConfig, TransferInfo, TransferPhase } from '@text-transfer/shared';
import { TextAssembler, buildAck } from '@text-transfer/shared';
import { api } from '@/lib/api';
import { createSocket, type AppSocket } from '@/lib/socket';
import { isWebRtcSupported } from '@/lib/webrtc-utils';

export interface ReceiverState {
  phase: TransferPhase;
  error: string | null;
  transfer: TransferInfo | null;
  text: string | null;
}

const ERROR_MESSAGES: Record<string, string> = {
  transfer_not_found: 'This transfer could not be found. It may have been removed.',
  transfer_expired: 'This transfer has expired.',
  transfer_consumed: 'This transfer has already been received and can no longer be opened.',
  sender_unavailable: 'The sender is not connected yet. Wait for them or ask them to re-open the transfer.',
  server_unavailable: 'Cannot reach the server. Check your connection and retry.',
};

/**
 * Receiver-side orchestration:
 *  1. REST: resolve the transfer by token (share link)
 *  2. Socket.IO: join as receiver; wait for the sender's offer
 *  3. WebRTC: answer, accept the DataChannel, reassemble chunked text
 *  4. ACK over the DataChannel; notify the signaling server for
 *     one-time invalidation
 */
export function useReceiverTransfer(token: string) {
  const [state, setState] = useState<ReceiverState>({
    phase: 'connecting',
    error: null,
    transfer: null,
    text: null,
  });

  const socketRef = useRef<AppSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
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
  const assemblerRef = useRef(new TextAssembler());
  const doneRef = useRef(false);

  const setPhase = useCallback(
    (phase: TransferPhase, extra: Partial<ReceiverState> = {}) =>
      setState((s) => ({ ...s, phase, ...extra })),
    [],
  );

  const createPeer = useCallback(
    (socket: AppSocket, tk: string) => {
      const old = pcRef.current;
      old?.close();
      candidateQueueRef.current = [];

      const pc = new RTCPeerConnection({ iceServers: iceRef.current });
      pcRef.current = pc;
      assemblerRef.current = new TextAssembler();

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          socket.emit('webrtc:ice-candidate', { token: tk, candidate: e.candidate.toJSON() });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
          setPhase('error', { error: 'Connection failed. Please retry.' });
        }
      };

      pc.ondatachannel = (event) => {
        const dc = event.channel;
        dc.binaryType = 'arraybuffer';
        setPhase('connected');

        dc.onopen = () => setPhase('transferring');
        dc.onmessage = (e) => {
          if (typeof e.data !== 'string') return;
          const full = assemblerRef.current.push(e.data);
          if (full !== null && !doneRef.current) {
            doneRef.current = true;
            try {
              dc.send(buildAck(full.length));
            } catch {
              /* ack is best-effort; complete event still fires */
            }
            setState((s) => ({ ...s, phase: 'complete', text: full }));
            socket.emit('transfer:complete', { token: tk });
            api.consume(tk).catch(() => undefined);
          }
        };
        dc.onerror = () => {
          if (!doneRef.current) {
            setPhase('error', { error: 'Data transfer was interrupted. Please retry.' });
          }
        };
      };

      return pc;
    },
    [setPhase],
  );

  const init = useCallback(async () => {
    doneRef.current = false;
    setState({ phase: 'connecting', error: null, transfer: null, text: null });

    if (!isWebRtcSupported()) {
      setState({
        phase: 'error',
        error: 'This browser does not support WebRTC. Try a modern browser.',
        transfer: null,
        text: null,
      });
      return;
    }

    try {
      const config = await api.config().catch(() => null);
      if (config?.iceServers) iceRef.current = config.iceServers;

      const { transfer } = await api.getTransfer(token);
      if (transfer.text) {
        doneRef.current = true;
        setState({ phase: 'complete', error: null, transfer, text: transfer.text });
        api.consume(token).catch(() => undefined);
        try {
          const socket = createSocket();
          socketRef.current = socket;
          socket.on('connect', () => {
            socket.emit('transfer:join', { token, role: 'receiver' }, () => {
              socket.emit('transfer:complete', { token });
            });
          });
        } catch {
          /* ignore socket error on immediate complete */
        }
        return;
      }
      setState((s) => ({ ...s, transfer }));

      const socket = createSocket();
      socketRef.current = socket;

      socket.on('transfer:ready', () => {
        setPhase('connecting');
      });
      socket.on('transfer:waiting-sender', () => {
        setPhase('sender-unavailable');
      });
      socket.on('webrtc:offer', async ({ sdp }) => {
        try {
          const pc = createPeer(socket, token);
          await pc.setRemoteDescription({ type: 'offer', sdp });

          // Drain any early ICE candidates received while setting remote description
          const queued = candidateQueueRef.current;
          candidateQueueRef.current = [];
          for (const cand of queued) {
            try {
              await pc.addIceCandidate(cand);
            } catch (err) {
              console.error('drain addIceCandidate failed', err);
            }
          }

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('webrtc:answer', { token, sdp: answer.sdp ?? '' });
          setPhase('connecting');
        } catch (err) {
          console.error(err);
          setPhase('error', { error: 'Could not establish a secure connection. Please retry.' });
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
      socket.on('transfer:peer-disconnected', () => {
        if (!doneRef.current) {
          setPhase('error', {
            error: 'The sender disconnected before the transfer finished. Please retry.',
          });
        }
      });
      socket.on('transfer:status', ({ phase, message }) => {
        if (doneRef.current) return;
        if (phase === 'error') {
          setPhase('error', { error: message ?? 'The transfer was cancelled by the sender.' });
        }
      });
      socket.on('transfer:expired', () => setPhase('expired'));
      socket.on('transfer:complete', () => {
        // Sender-side completion mirror; receiver UI already updates from ACK.
      });
      socket.on('transfer:error', ({ code, message }) => {
        if (doneRef.current) return;
        setPhase(
          code === 'transfer_expired' ? 'expired' : code === 'transfer_consumed' ? 'consumed' : 'error',
          { error: ERROR_MESSAGES[code] ?? message },
        );
      });

      socket.on('connect', () => {
        socket.emit('transfer:join', { token, role: 'receiver' }, (ack) => {
          if (!ack?.ok) {
            const code = ack?.error ?? 'transfer_not_found';
            setPhase(
              code === 'transfer_expired'
                ? 'expired'
                : code === 'transfer_consumed'
                  ? 'consumed'
                  : 'error',
              { error: ERROR_MESSAGES[code] ?? 'Could not join the transfer.' },
            );
          }
        });
      });
    } catch (err) {
      const code = err instanceof Error && 'code' in err ? String((err as { code: unknown }).code) : '';
      setState({
        phase:
          code === 'transfer_expired'
            ? 'expired'
            : code === 'transfer_consumed'
              ? 'consumed'
              : 'error',
        error: ERROR_MESSAGES[code] ?? (err instanceof Error ? err.message : 'Could not open this transfer.'),
        transfer: null,
        text: null,
      });
    }
  }, [createPeer, setPhase, token]);

  useEffect(() => {
    void init();
    return () => {
      socketRef.current?.disconnect();
      pcRef.current?.close();
      socketRef.current = null;
      pcRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  /** Called when the client-side countdown reaches zero. */
  const markExpired = useCallback(() => {
    setState((s) => (s.phase === 'complete' ? s : { ...s, phase: 'expired' }));
  }, []);

  return { state, retry: init, markExpired };
}
