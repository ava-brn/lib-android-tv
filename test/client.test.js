const assert = require('node:assert/strict');
const { once } = require('node:events');
const { afterEach, beforeEach, test } = require('node:test');
const tls = require('node:tls');

const { CertificateGenerator, RemoteManager } = require('../dist/index.js');
const { RemoteMessageManager } = require('../dist/RemoteMessageManager.js');

const messages = new RemoteMessageManager();
const credentials = CertificateGenerator.generateFull('AVA OS', 'CNT', 'ST', 'LOC', 'O', 'OU');

const configure = () => messages.create({ remoteConfigure: { code1: 639, deviceInfo: { model: 'TV' } } });
const currentApp = (appPackage, label) => messages.create({ remoteImeKeyInject: { appInfo: { appPackage, label } } });
const ping = (val1) => messages.create({ remotePingRequest: { val1 } });

let tv, remote, sockets, received;

beforeEach(async () => {
    sockets = [];
    tv = tls.createServer({ ...credentials, requestCert: true, rejectUnauthorized: false }, (socket) => {
        socket.on('error', () => { });
        socket.setNoDelay(true);
        sockets.push(socket);
        tv.emit('remote', socket);
    });
    await new Promise((resolve) => tv.listen(0, '127.0.0.1', resolve));

    remote = new RemoteManager('127.0.0.1', tv.address().port, credentials.key, credentials.cert);
});

afterEach(() => {
    remote.disconnect();
    sockets.forEach((socket) => socket.destroy());
    tv.close();
});

async function connect() {
    received = [];
    remote.on('message', (message) => received.push(JSON.parse(message)));
    remote.on('error', () => { });
    const [[socket]] = await Promise.all([once(tv, 'remote'), remote.connect()]);
    return socket;
}

/** Resolves with the value of the next ping the remote answers. */
async function nextPong(socket) {
    const [data] = await once(socket, 'data', { signal: AbortSignal.timeout(1000) });
    return messages.parse(data).remotePingResponse.val1;
}

test('reads two messages that arrive in one packet', async () => {
    const socket = await connect();
    socket.write(Buffer.concat([currentApp('com.disney.disneyplus'), ping(7)]));

    assert.equal(await nextPong(socket), 7);
    assert.equal(received[0].remoteImeKeyInject.appInfo.appPackage, 'com.disney.disneyplus');
});

for (const size of [100, 127, 128, 300, 20000]) {
    test(`reads a message with a ${size} character label and still answers pings`, async () => {
        const socket = await connect();
        const label = 'x'.repeat(size);
        socket.write(currentApp('app', label));
        socket.write(ping(8));

        assert.equal(await nextPong(socket), 8);
        assert.equal(received[0].remoteImeKeyInject.appInfo.label, label);
    });
}

test('reads a message that arrives byte by byte', async () => {
    const socket = await connect();
    const pong = nextPong(socket);
    for (const byte of Buffer.concat([currentApp('app', 'x'.repeat(200)), ping(9)])) {
        socket.write(Buffer.from([byte]));
        await new Promise(setImmediate);
    }

    assert.equal(await pong, 9);
    assert.equal(received.length, 1);
});

test('gets ready again after the connection ended in the middle of a message', async () => {
    const first = await connect();
    const closed = once(remote, 'log').then(async function wait([text]) {
        return text === 'Connection closed' || wait(await once(remote, 'log'));
    });
    first.end(currentApp('app', 'x'.repeat(200)).subarray(0, 50));
    await closed;

    const second = await connect();
    const ready = once(remote, 'ready', { signal: AbortSignal.timeout(1000) });
    second.write(configure());
    await ready;
});

test('closes the connection when the message length is invalid', async () => {
    const socket = await connect();
    const closed = once(socket, 'close', { signal: AbortSignal.timeout(1000) });
    socket.write(Buffer.alloc(6, 0xff));
    await closed;
});
