// A still picture from a camera, the same one Apple Home shows. Nothing is stored.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const MAX = 8 * 1024 * 1024;

/** Asks a camera's own bridge on this machine. Needs its setup code, which Homebridge keeps in its storage folder. */
const ask = (port, code) => new Promise((resolve, reject) => {
  const body = JSON.stringify({ 'resource-type': 'image', 'image-width': 1280, 'image-height': 720 });
  const req = http.request({ host: '127.0.0.1', port, path: '/resource', method: 'POST', timeout: 20_000,
    headers: { Authorization: code, 'Content-Type': 'application/hap+json', 'Content-Length': Buffer.byteLength(body) } }, (res) => {
    const parts = [];
    let size = 0;
    res.on('data', (d) => { size += d.length; if (size > MAX) req.destroy(new Error('Too large')); else parts.push(d); });
    res.on('end', () => {
      const image = Buffer.concat(parts);
      if (res.statusCode === 200 && image[0] === 0xff && image[1] === 0xd8) resolve(image);
      else reject(new Error(`HTTP ${res.statusCode}`));
    });
    res.on('error', reject);
  });
  req.on('timeout', () => req.destroy(new Error('timeout'))).on('error', reject);
  req.end(body);
});

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

/** `accessories` is what the Homebridge UI lists for the signed-in person, so nobody sees a camera they couldn't see there. */
export async function picture(storage, accessories, id) {
  const camera = (Array.isArray(accessories) ? accessories : []).find((s) => s?.type === 'CameraRTPStreamManagement' && s.instance?.username === id);
  const port = Number(camera?.instance.port);
  if (!camera || !/^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/i.test(id) || !(port > 0 && port < 65536)) fail(404, "That camera isn't there any more.");
  let code;
  try { code = JSON.parse(fs.readFileSync(path.join(storage, 'persist', `AccessoryInfo.${id.replaceAll(':', '').toUpperCase()}.json`), 'utf8')).pincode; } catch { /* handled below */ }
  if (typeof code !== 'string') fail(404, "This camera can't share pictures with the app.");
  try { return await ask(port, code); } catch { return fail(503, 'No recent picture from the camera.'); }
}
