// Stands in for the database, so the browser tests touch no real data. It knows the calls the site makes, and no others.
import http from 'node:http';

const answers = { send_feedback: null, log_error: null, heartbeat: { ok: true, courses: 227, minors: 16 } };

export const mock = http.createServer((req, res) => {
  req.resume();
  const fn = req.url.replace('/rpc/', ''), known = req.method === 'POST' && Object.hasOwn(answers, fn);
  res.writeHead(known ? 200 : 404, { 'content-type': 'application/json' });
  res.end(JSON.stringify(known ? answers[fn] : { message: 'Not found' }));
});
