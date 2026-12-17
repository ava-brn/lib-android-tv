"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MessageBuffer = void 0;
/**
 * Splits the incoming byte stream into messages.
 *
 * Every message starts with its length as a varint: one byte up to 127, more
 * bytes above. TCP keeps no message boundaries, so one chunk can hold several
 * messages, or only a part of one.
 */
class MessageBuffer {
    static MAX_LENGTH_BYTES = 5;
    bytes = Buffer.alloc(0);
    /**
     * Adds a chunk and returns all messages that are complete now, each
     * including its length prefix.
     */
    push(chunk) {
        this.bytes = Buffer.concat([this.bytes, chunk]);
        const messages = [];
        let end = this.endOfFirstMessage();
        while (end !== undefined && end <= this.bytes.length) {
            messages.push(this.bytes.subarray(0, end));
            this.bytes = this.bytes.subarray(end);
            end = this.endOfFirstMessage();
        }
        return messages;
    }
    /** Undefined while the length prefix itself is incomplete. */
    endOfFirstMessage() {
        let length = 0;
        for (let i = 0; i < this.bytes.length; i++) {
            if (i >= MessageBuffer.MAX_LENGTH_BYTES) {
                throw new Error('Invalid message length');
            }
            const byte = this.bytes[i];
            length += (byte & 0x7f) * 2 ** (7 * i);
            if (byte < 0x80) {
                return i + 1 + length;
            }
        }
        return undefined;
    }
}
exports.MessageBuffer = MessageBuffer;
//# sourceMappingURL=MessageBuffer.js.map