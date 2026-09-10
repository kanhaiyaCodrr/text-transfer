import { buildTextMessages, type DcMessage } from '@text-transfer/shared';

/**
 * Send all chunked messages over a DataChannel, applying backpressure
 * when the SCTP send buffer fills up.
 */
export async function sendChunks(dc: RTCDataChannel, text: string): Promise<void> {
  const messages: DcMessage[] = buildTextMessages(text);
  for (const msg of messages) {
    if (dc.readyState !== 'open') throw new Error('DataChannel closed before send completed.');
    dc.send(JSON.stringify(msg));
    if (dc.bufferedAmount > 256 * 1024) {
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          dc.removeEventListener('bufferedamountlow', done);
          resolve();
        };
        dc.bufferedAmountLowThreshold = 64 * 1024;
        dc.addEventListener('bufferedamountlow', done);
        // Safety net: never hang the UI if the event doesn't fire.
        setTimeout(done, 15_000);
      });
    }
  }
}

export function isWebRtcSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'RTCPeerConnection' in window &&
    'RTCDataChannel' in window
  );
}
