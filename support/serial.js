/**
 * Recording of what the device prints over USB. The device is only listened to; the one thing
 * sent to it is the restart over the control lines. The port is always given back, otherwise the
 * installer on the next tab could not open it.
 */
export const serialSupported = () => typeof navigator !== 'undefined' && !!navigator.serial;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_LINE = 4000;

export class Recorder {
    /** onLine(text), onEnd(error or null) - onEnd exactly once per start(). */
    constructor(onLine, onEnd) { this.onLine = onLine; this.onEnd = onEnd; this.port = null; this.reader = null; this.stopping = false; }
    get running() { return !!this.port; }

    /** Needs a click: the browser shows its list of ports. */
    async start() {
        if (this.port) return;
        const port = await navigator.serial.requestPort();
        await port.open({ baudRate: 115200, bufferSize: 65536 });
        this.port = port; this.stopping = false;
        this.done = this.loop(port);
    }

    async loop(port) {
        let error = null, rest = '';
        const decoder = new TextDecoder();
        const take = (text) => {
            const parts = (rest + text).split(/\r?\n/);
            rest = parts.pop();
            if (rest.length > MAX_LINE) { parts.push(rest); rest = ''; }
            parts.forEach((l) => this.onLine(l));
        };
        // A garbled byte ends the stream but not the connection: port.readable is then a new one.
        while (port.readable && !this.stopping) {
            const reader = this.reader = port.readable.getReader();
            try {
                for (;;) {
                    const { value, done } = await reader.read();
                    if (done) break;
                    take(decoder.decode(value, { stream: true }));
                }
            } catch (e) {
                if (!port.readable) error = e; // unplugged
                else await wait(50);
            } finally { reader.releaseLock(); }
        }
        if (!this.stopping && !error) error = new Error('disconnected');
        if (rest) this.onLine(rest);
        this.reader = null;
        try { await port.close(); } catch (e) { /* unplugged */ }
        this.port = null;
        this.onEnd(this.stopping ? null : error);
    }

    async stop() {
        if (!this.port) return;
        this.stopping = true;
        try { if (this.reader) await this.reader.cancel(); } catch (e) { /* unplugged */ }
        await this.done;
    }

    /** RTS alone pulls the reset line (DTR would select the boot loader). */
    async restart() {
        if (!this.port) return;
        await this.port.setSignals({ dataTerminalReady: false, requestToSend: true });
        await wait(150);
        await this.port.setSignals({ dataTerminalReady: false, requestToSend: false });
    }
}
