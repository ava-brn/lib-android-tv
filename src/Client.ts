import { EventEmitter } from "node:events";
import { connect, TLSSocket } from "node:tls";
import { MessageBuffer } from "./MessageBuffer";

export class Client extends EventEmitter {
    protected host: string;
    protected port: number;
    protected socket?: TLSSocket;
    protected connectionTimeout: number;
    private key: string;
    private cert: string;

    constructor(host: string, port: number, key: string, cert: string, connectionTimeout: number) {
        super();

        if (!host) { throw new Error('Host is required'); }
        if (!port) { throw new Error('Port is required'); }
        if (!key)  { throw new Error('Key is required');  }
        if (!cert) { throw new Error('Cert is required'); }

        this.host = host;
        this.port = port;
        this.key = key;
        this.cert = cert;

        this.connectionTimeout = connectionTimeout;
    }

    async connect(): Promise<boolean> {
        return new Promise((resolve, reject) => {
            if (this.socket) {
                if (this.socket.readyState === 'open') {
                    this.emit('log', 'Connection already open');
                    return resolve(false);
                }

                if (this.socket.connecting) {
                    this.emit('log', 'Socket is connecting. Waiting for secureConnect event');
                    return this.socket.once('secureConnect', () => {
                        resolve(false);
                    })
                }

                this.emit('log', 'Socket exists, but not connecting. Destroy and try again', this.socket.readyState);
                this.socket.destroy();
            }

            this.emit('log', 'Creating socket');

            this.socket = connect(this.options, () => {
                this.emit('log', 'Connected');
                resolve(true);
            })

            this.socket.on('error', (error) => {
                this.emit('error', error);
                this.socket?.destroy();
                reject(error);
            });

            this.socket.on('end', () => this.emit('log', `The device ${this.host} closed the connection.`));

            this.socket.on('close', () => {
                this.emit('log', 'Connection closed');
                this.socket?.removeAllListeners();
                this.removeAllListeners();
            });

            // One per socket, so a reconnect never continues with old data.
            const buffer = new MessageBuffer();
            this.socket.on('data', (data) => {
                let messages: Buffer[];
                try {
                    messages = buffer.push(data);
                } catch (error) {
                    // The stream can't be read any further, only a new connection helps.
                    this.socket?.destroy(error as Error);
                    return;
                }

                for (const message of messages) {
                    try {
                        this.emit('raw', message);
                    } catch (error) {
                        this.emit('error', 'Error on processing data', error);
                    }
                }
            });

        });
    }

    disconnect() {
        this.emit('log', 'Disconnecting from ' + this.host);
        this.socket?.destroy();
    }

    private get options() {
        return {
            host: this.host,
            port: this.port,
            key: this.key,
            cert: this.cert,
            rejectUnauthorized: false,
        }
    }
}
