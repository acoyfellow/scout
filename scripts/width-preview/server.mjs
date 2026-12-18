import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const [cloudterm, firstlight, binary] = process.argv.slice(2).map(x => resolve(x));
assert(binary, 'usage: node server.mjs CLOUDTERM FIRSTLIGHT MUTANT_BINARY');
const base = '7f33b770ee5dbe8d08efad9965535aff8bea55e3';
const head = 'ae257daab9024e9b6c6c6ee4e8ffc66193abb1e0';
const verifier = 'fb35a8a13bf0e888d32efd7eef699bd9d6bd030d';
const ledger = 'https://firstlight.customer0.dev/api/ledger?ledger=cloudterm-native-ae257daa';
const entry = 'f9667bba99a5868525e7470d7646ada9ffa00a27968d4a77aecb83c02c6f90e8';
const operators = 'cond-boundary-gt,cond-boundary-lt,logical-and-to-or,logical-or-to-and,equality-strict-to-loose-neg,inequality-to-equality,return-true-to-false,return-false-to-true';
const exec = promisify(execFile);
async function measure(sha, original) {
  const root = await mkdtemp(join(tmpdir(), 'scout-width-'));
  const deadline = Date.now() + 45000;
  async function run(file, args, cwd = root) {
    const timeout = deadline - Date.now();
    assert(timeout > 0, 'budget exhausted');
    return (await exec(file, args, {cwd, env:{PATH:process.env.PATH, HOME:root}, timeout, killSignal:'SIGKILL'})).stdout.trim();
  }
  async function checkout(repo, name, ref) {
    const path = join(root,name);
    await run('git',['clone','--quiet','--no-local','--no-checkout','--',repo,path]);
    await run('git',['checkout','--quiet','--detach',ref],path);
    assert.equal(await run('git',['rev-parse','HEAD'],path),ref);
    return path;
  }
  try {
    const subject = await checkout(cloudterm,'subject',sha);
    const report = JSON.parse(await run(binary,['run','--repo',subject,'--file','src/wcwidth.ts','--operators',operators,
      '--test','bun test src/wcwidth.test.ts','--timeout-ms','4000','--concurrency','1','--json']));
    assert.equal(await run('git',['status','--porcelain'],subject),'');
    assert.equal(report.total,6);
    assert.equal(report.mutants.length,6);
    assert.equal(new Set(report.mutants.map(m => m.id)).size,6);
    assert(report.mutants.every(m => ['survived','killed'].includes(m.status)));
    if (!original) return report;
    assert.deepEqual(report.mutants.map(m=>m.id), original.mutants.map(m=>m.id));
    assert(report.mutants.every(m=>m.status==='killed'));
    const fl = await checkout(firstlight,'verifier',verifier);
    const response = await fetch(ledger,{redirect:'error',signal:AbortSignal.timeout(Math.max(1,Math.min(8000,deadline-Date.now())))});
    assert(response.ok);
    const body = await response.json();
    assert.equal(body.chainOk,true);
    const claim = body.claims.find(c=>c.entryHash===entry);
    assert(claim,'missing pinned entry');
    await writeFile(join(root,'report.json'),JSON.stringify(report));
    await writeFile(join(root,'claim.json'),JSON.stringify({claim}));
    const proof = JSON.parse(await run(process.execPath,['--experimental-strip-types',join(fl,'scripts/cloudterm-native.mjs'),subject,sha,'report.json','claim.json']));
    assert.equal(proof.entryHash,entry);
    assert.equal(proof.subjectSha,head);
    assert.equal(proof.caught,6);
    return { ...proof, ledger };
  } finally { await rm(root,{recursive:true,force:true}); }
}
const report = await measure(base);
const findings = report.mutants.filter(m=>m.status==='survived');
assert(findings.length > 0);
const state = { base,head,findings,phase:'ready' };
const html = await readFile(new URL('./index.html',import.meta.url));
const server = createServer(async (req,res)=>{
  const host = `127.0.0.1:${server.address().port}`;
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'");
  function reject(code){ res.writeHead(code); res.end(); }
  if (req.headers.host!==host) return reject(403);
  if (req.method==='GET' && req.url==='/') {
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}); return res.end(html);
  }
  if (req.method==='POST' && req.url==='/dispatch') {
    if (req.headers.origin!==`http://${host}` || req.headers['x-scout']!=='verify' || req.headers['transfer-encoding'] || Number(req.headers['content-length']??0)!==0) return reject(403);
    if (state.phase!=='ready') return reject(409);
    state.phase='running';
    try { state.proof=await measure(head,report); state.phase='verified'; }
    catch(error){ console.error(error.message); state.phase='failed'; }
  } else if (req.method!=='GET'||req.url!=='/state') return reject(404);
  res.writeHead(200,{'Content-Type':'application/json'}); res.end(JSON.stringify(state));
});
server.listen(0,'127.0.0.1',()=>console.log(`http://127.0.0.1:${server.address().port}`));
