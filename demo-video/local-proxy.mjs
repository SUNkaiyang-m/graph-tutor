// Minimal local CONNECT forwarder: Chrome talks to 127.0.0.1:18080 with NO
// auth; this process re-issues the CONNECT to the sandbox egress proxy
// with Proxy-Authorization attached pre-emptively (curl-style). The egress
// proxy drops unauthenticated CONNECTs instead of answering 407, which is
// why Chrome/Playwright proxy auth fails with ERR_TUNNEL_CONNECTION_FAILED.
import http from 'node:http';
import net from 'node:net';

const upstream = new URL(process.env.HTTPS_PROXY || process.env.https_proxy || '');
if (!upstream.hostname) { console.error('local-proxy: no HTTPS_PROXY in env'); process.exit(1); }
const auth = 'Basic ' + Buffer.from(
  decodeURIComponent(upstream.username) + ':' + decodeURIComponent(upstream.password)).toString('base64');
const UP_HOST = upstream.hostname;
const UP_PORT = Number(upstream.port || 3128);

const server = http.createServer();
server.on('connect', (req, cltSocket, head) => {
  const upstreamSocket = net.connect(UP_PORT, UP_HOST, () => {
    upstreamSocket.write(
      `CONNECT ${req.url} HTTP/1.1\r\nHost: ${req.url}\r\nProxy-Authorization: ${auth}\r\nProxy-Connection: keep-alive\r\n\r\n`);
    let buf = Buffer.alloc(0);
    const onData = (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const idx = buf.indexOf('\r\n\r\n');
      if (idx === -1) return;
      const header = buf.subarray(0, idx).toString();
      upstreamSocket.removeListener('data', onData);
      if (!/^HTTP\/\d\.\d 200/.test(header)) {
        console.error('local-proxy: upstream refused CONNECT', req.url, header.split('\r\n')[0]);
        cltSocket.end(); upstreamSocket.destroy(); return;
      }
      cltSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      const rest = buf.subarray(idx + 4);
      if (rest.length) cltSocket.write(rest);
      upstreamSocket.pipe(cltSocket);
      cltSocket.pipe(upstreamSocket);
    };
    upstreamSocket.on('data', onData);
  });
  upstreamSocket.on('error', (e) => { cltSocket.destroy(); });
  cltSocket.on('error', () => upstreamSocket.destroy());
  if (head && head.length) cltSocket.unshift(head);
});
server.on('request', (req, res) => { res.writeHead(405); res.end(); });
server.listen(18080, '127.0.0.1', () => console.log('local-proxy listening on 127.0.0.1:18080 -> ' + UP_HOST + ':' + UP_PORT));
