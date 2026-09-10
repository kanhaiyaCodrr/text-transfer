import { describe, it, expect } from 'vitest';
import {
  buildTextMessages,
  TextAssembler,
  buildAck,
  parseAck,
  CHUNK_SIZE,
} from '@text-transfer/shared';

describe('DataChannel chunk protocol', () => {
  it('round-trips empty-ish small text', () => {
    const text = 'Hello from Device A!\nThis is a text transfer test.';
    const msgs = buildTextMessages(text);
    const assembler = new TextAssembler();
    let result: string | null = null;
    for (const m of msgs) {
      result = assembler.push(JSON.stringify(m));
    }
    expect(result).toBe(text);
  });

  it('round-trips Unicode + emoji including multi-code-point sequences', () => {
    const text = 'Party 🎉 café 日本語 مرحبا 👨‍👩‍👧‍👦 \nnewline\tTab™€';
    const msgs = buildTextMessages(text);
    const assembler = new TextAssembler();
    let result: string | null = null;
    for (const m of msgs) result = assembler.push(JSON.stringify(m));
    expect(result).toBe(text);
  });

  it('chunks large text and reassembles out-of-order delivery', () => {
    const text = '界'.repeat(50_000);
    const msgs = buildTextMessages(text);
    const meta = msgs[0]!;
    expect(meta.type).toBe('meta');
    const chunks = msgs.slice(1);
    expect(chunks.length).toBeGreaterThan(1);

    const assembler = new TextAssembler();
    expect(assembler.push(JSON.stringify(meta))).toBeNull();

    // Shuffle delivery order.
    const shuffled = chunks.map((m) => JSON.stringify(m)).sort(() => 0.5 - Math.random());
    let result: string | null = null;
    for (const raw of shuffled) {
      result = assembler.push(raw);
    }
    expect(result).toBe(text);
    expect(result?.length).toBe(50_000);
  });

  it('rejects duplicate chunks', () => {
    const text = 'x'.repeat(CHUNK_SIZE * 2 + 5);
    const msgs = buildTextMessages(text);
    const assembler = new TextAssembler();
    assembler.push(JSON.stringify(msgs[0]));
    assembler.push(JSON.stringify(msgs[1]));
    // Duplicate chunk index 1 must be rejected (null), not corrupt state.
    expect(assembler.push(JSON.stringify(msgs[1]))).toBeNull();
    expect(assembler.push(JSON.stringify(msgs[2]))).toBeNull();
    expect(assembler.push(JSON.stringify(msgs[3]))).toBe(text);
  });

  it('detects length mismatch on completion', () => {
    const msgs = buildTextMessages('abcdef');
    const assembler = new TextAssembler();
    assembler.push(JSON.stringify(msgs[0]));
    // Tamper: chunk claims different content length than meta.
    const tampered = JSON.stringify({ type: 'chunk', index: 0, data: 'xyz' });
    // meta expects 6 chars over 1 chunk; single chunk with 3 chars fails check.
    const result = assembler.push(tampered);
    expect(result).toBeNull();
  });

  it('ignores garbage messages', () => {
    const assembler = new TextAssembler();
    expect(assembler.push('not json')).toBeNull();
    expect(assembler.push(JSON.stringify({ type: 'unknown' }))).toBeNull();
  });

  it('ack messages serialize and parse', () => {
    expect(parseAck(buildAck(2430))).toBe(2430);
    expect(parseAck('garbage')).toBeNull();
  });
});
