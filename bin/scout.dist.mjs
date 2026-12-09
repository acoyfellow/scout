#!/usr/bin/env node
import{copyFileSync as e,existsSync as t,mkdirSync as n,readFileSync as r,readdirSync as i,rmSync as a,statSync as o,writeFileSync as s}from"node:fs";import c from"node:os";import l from"node:path";import{fileURLToPath as u,pathToFileURL as d}from"node:url";import{execFile as f,execFileSync as p}from"node:child_process";import{createHash as m}from"node:crypto";import{promisify as h}from"node:util";import{createInterface as g}from"node:readline";var _=e=>{let t=e.verifySpec?.checkId??e.attribution??e.title;return`${e.layer}::${t}`.replace(/https?:\/\/[^/\s]+/g,`<origin>`).replace(/-[a-f0-9]{6,12}(\.[a-z0-9]+)$/gi,`-<hash>$1`).replace(/\b\d+ms\b/g,`<ms>`)},v=e=>{try{return`${e.method.toUpperCase()} ${new URL(e.url).pathname}`}catch{return`${e.method.toUpperCase()} ${e.url}`}},y=(e,t,n,r)=>{let i=new Set(e.findings.map(_)),a=new Set(t.findings.map(_)),o=new Set,s=new Set;for(let e of new Set([...i,...a]))i.has(e)&&a.has(e)?o.add(e):s.add(e);let c=new Set([...i,...a]),l=new Set(n.findings.map(_)),u=n.findings.filter(e=>!c.has(_(e))),d=e.findings.filter(e=>{let t=_(e);return o.has(t)&&!l.has(t)}),f=new Set;for(let n of[...e.networkLog,...t.networkLog])n.status>=400&&f.add(v(n));let p=new Set,m=[];for(let e of n.networkLog){if(e.status<400)continue;let t=v(e);if(f.has(t)||p.has(t))continue;p.add(t);let[n,r]=t.split(` `,2);m.push({method:n??e.method,path:r??e.url,status:e.status})}return{prodUrl:e.url,previewUrl:n.url,durationMs:r,preExistingCount:o.size,flakyMaskedCount:s.size,regressions:u,resolved:d,newFailedRequests:m}},b=e=>{let t=[`scout diff-live (${e.durationMs}ms)`,`  prod:    ${e.prodUrl}  (2x baseline: ${e.preExistingCount} pre-existing, ${e.flakyMaskedCount} flaky-masked)`,`  preview: ${e.previewUrl}`,``];if(e.regressions.length===0&&e.newFailedRequests.length===0)t.push(`  PASS — 0 new regressions introduced by preview.`);else{t.push(`  FAIL — ${e.regressions.length} new finding regression(s), ${e.newFailedRequests.length} new failed request(s):`);for(let n of e.regressions)t.push(`    • [${n.severity.toUpperCase()}/${n.layer}] ${n.title}`),t.push(`      where: ${n.attribution}`),n.fixHint&&t.push(`      fix:   ${n.fixHint}`);for(let n of e.newFailedRequests)t.push(`    • [HTTP ${n.status}] ${n.method} ${n.path} (new failure vs prod)`)}if(e.resolved.length>0){t.push(`\n  Resolved vs prod (${e.resolved.length}):`);for(let n of e.resolved)t.push(`    ✓ [${n.layer}] ${n.title}`)}return t.join(`
`)},x=(e,t,n=``)=>{if(Object.is(e,t))return[];if(e===null||t===null||typeof e!=`object`||typeof t!=`object`)return[{path:n||`$`,baseline:e,candidate:t}];if(Array.isArray(e)||Array.isArray(t)){if(!Array.isArray(e)||!Array.isArray(t))return[{path:n||`$`,baseline:e,candidate:t}];let r=Math.max(e.length,t.length),i=[];for(let a=0;a<r;a++)i.push(...x(e[a],t[a],`${n}[${a}]`));return i}let r=e,i=t,a=new Set([...Object.keys(r),...Object.keys(i)]),o=[];for(let e of Array.from(a).sort()){let t=n?`${n}.${e}`:e;o.push(...x(r[e],i[e],t))}return o},S=async(e,t)=>{t.kind===`fault`?await e(`diag_fault`,t.rule):t.kind===`concurrent`?await Promise.all(t.calls.map(t=>e(`diag_action`,{name:t.name,params:t.params}))):await e(`diag_action`,{name:t.name,params:t.params})},C=e=>e.label,w=async(e,t,n)=>{let r=[...t],i=0,a=async t=>{i++,await e(`diag_action`,{name:`__reset__`});for(let n of t)await S(e,n);return n()};for(let e=r.length-1;e>=0;e--){let t=[r[e]];if(await a(t))return{minimal:t,attempts:i}}let o=!0;for(;o&&r.length>1;){o=!1;for(let e=0;e<r.length;e++){let t=[...r.slice(0,e),...r.slice(e+1)];if(t.length!==0&&await a(t)){r=t,o=!0;break}}}return{minimal:r,attempts:i}},ee=(e,t,n,r)=>[`## [${e.id}] ${e.title} (${e.severity})`,`- Shrunk trace: **${t} exploration steps -> ${n.length} minimal step(s)**`,`- Failing state hash: \`${r}\``,`- Expected: ${e.expected}`,`- Actual: ${e.actual}`,`- Detail: ${e.detail}`,``,`### Minimal reproducer`,...n.map((e,t)=>`${t+1}. \`${C(e)}\``)].join(`
`),T=()=>[{kind:`action`,name:`select_filter`,params:{tag:`all`},label:`select_filter(all)`},{kind:`action`,name:`set_billing`,params:{cycle:`annual`},label:`set_billing(annual)`},{kind:`action`,name:`set_billing`,params:{cycle:`monthly`},label:`set_billing(monthly)`},{kind:`action`,name:`select_filter`,params:{tag:`security`},label:`select_filter(security)`},{kind:`action`,name:`apply_coupon`,params:{code:`SAVE50`},label:`apply_coupon(SAVE50)`},{kind:`fault`,rule:{id:`race_slow_security`,match:`/api/catalog?tag=security`,delayMs:140,once:!0},label:`fault(delay 140ms /api/catalog?tag=security)`},{kind:`concurrent`,calls:[{name:`select_filter`,params:{tag:`security`}},{name:`select_filter`,params:{tag:`pro`}}],label:`race(select_filter(security) || select_filter(pro))`},{kind:`fault`,rule:{id:`chaos_catalog_500`,match:`/api/catalog`,status:500,once:!0},label:`fault(HTTP 500 /api/catalog)`},{kind:`action`,name:`select_filter`,params:{tag:`pro`},label:`select_filter(pro)`},{kind:`concurrent`,calls:[{name:`submit_checkout`,params:{}},{name:`submit_checkout`,params:{}}],label:`race(submit_checkout || submit_checkout)`}],te=e=>{let t=[];return typeof e.appliedCoupon==`string`&&t.push(`coupon:${e.appliedCoupon}`),typeof e.billingCycle==`string`&&t.push(e.billingCycle),typeof e.selectedFilter==`string`&&t.push(`tab:${e.selectedFilter}`),typeof e.submittedOrderCount==`number`&&e.submittedOrderCount>0&&t.push(`orders:${e.submittedOrderCount}`),t.join(` · `)||`initial`},ne=async(e,t={})=>{let n=performance.now(),r=t.steps??T();await e(`diag_action`,{name:`__reset__`});let i=new Map,a=[],o=[],s=new Map,c=async()=>{let t=await e(`diag_state`,{}),n=await e(`diag_invariants`,{}),r=String(t.stateHash??`00000000`),a=Array.isArray(n.checks)?n.checks:[],o=a.filter(e=>!e.ok).map(e=>e.id),s=t.state??{};if(!i.has(r))i.set(r,{hash:r,index:i.size,failingIds:o,summary:te(s)});else if(o.length>0){let e=i.get(r),t=Array.from(new Set([...e.failingIds,...o]));i.set(r,{...e,failingIds:t})}return{hash:r,checks:a}},l=await c(),u=0,d=0;for(let n of r){n.kind===`fault`&&d++,await S(e,n),o.push(n),u++;let r=await c(),f=r.checks.filter(e=>!e.ok),p=[];for(let e of f)s.has(e.id)||(s.set(e.id,{inv:e,trace:[...o],stateHash:r.hash}),p.push(e));a.push({from:l.hash,to:r.hash,label:n.label,isFault:n.kind===`fault`||n.kind===`concurrent`,triggeredFailure:p.length>0}),l=r,t.onProgress?.({nodes:Array.from(i.values()),edges:[...a],stepsExecuted:u,faultsInjected:d})}let f=[];for(let[t,n]of s.entries()){let r=await w(e,n.trace,async()=>{let n=await e(`diag_invariants`,{});return(Array.isArray(n.failingIds)?n.failingIds:[]).includes(t)});f.push({fingerprint:`${t}@${n.stateHash}`,invariantId:t,title:n.inv.title,severity:n.inv.severity,detail:n.inv.detail,expected:n.inv.expected,actual:n.inv.actual,rawStepCount:n.trace.length,shrunkStepCount:r.minimal.length,shrinkAttempts:r.attempts,minimalSteps:r.minimal,stateHash:n.stateHash,markdown:ee(n.inv,n.trace.length,r.minimal,n.stateHash)})}await e(`diag_action`,{name:`__reset__`});for(let t of r)await S(e,t);return{durationMs:Math.max(1,Math.round(performance.now()-n)),stepsExecuted:u,faultsInjected:d,uniqueStates:i.size,nodes:Array.from(i.values()),edges:a,findings:f}},re=async(e,t,n=T())=>{let r=performance.now();await Promise.all([e(`diag_action`,{name:`__reset__`}),t(`diag_action`,{name:`__reset__`})]);let i=[],a=null,o=[],s=[];for(let r=0;r<n.length;r++){let c=n[r];await Promise.all([S(e,c),S(t,c)]),s.push(c);let[l,u]=await Promise.all([e(`diag_state`,{}),t(`diag_state`,{})]),d=String(l.stateHash??``),f=String(u.stateHash??``),p=x(l.state,u.state),m=p.length===0;!m&&a===null&&(a=r+1,o=p),i.push({stepIndex:r+1,label:c.label,baselineHash:d,candidateHash:f,matched:m,diffs:p})}let c=[],l=0;if(a!==null){let r=n.slice(0,a);l=r.length;let i=async n=>{await Promise.all([e(`diag_action`,{name:`__reset__`}),t(`diag_action`,{name:`__reset__`})]);for(let r of n)await Promise.all([S(e,r),S(t,r)]);let[r,i]=await Promise.all([e(`diag_state`,{}),t(`diag_state`,{})]);return x(r.state,i.state).length>0},o=[...r];for(let e=o.length-1;e>=0;e--)if(await i([o[e]])){o=[o[e]];break}if(o.length>1){let e=!0;for(;e&&o.length>1;){e=!1;for(let t=0;t<o.length;t++){let n=[...o.slice(0,t),...o.slice(t+1)];if(n.length>0&&await i(n)){o=n,e=!0;break}}}}c=o}return{durationMs:Math.max(1,Math.round(performance.now()-r)),stepsRun:i.length,divergedCount:i.filter(e=>!e.matched).length,steps:i,firstDivergenceStep:a,rawStepsToDivergence:l,shrunkDivergenceSteps:c,firstDiffs:o}},E=e=>e===`critical`?100:e===`high`?70:e===`medium`?40:15,D=(e,t)=>{let n=0x811c9dc5,r=`${e}:${t}`;for(let e=0;e<r.length;e++)n^=r.charCodeAt(e),n=Math.imul(n,16777619);return`f_${(n>>>0).toString(16).padStart(8,`0`)}`},O=e=>{try{let t=new URL(e);return`${t.pathname}${t.search}`.slice(0,100)||`/`}catch{return e.slice(0,100)}},ie=e=>{try{return new URL(e).pathname.replace(/([.-])[a-f0-9]{7,}(\.(?:m?js|css|wasm|woff2))$/i,`$1*$2`).slice(0,100)}catch{return e.replace(/\?.*$/,``).slice(0,100)}},ae=[`cond-boundary-gt`,`cond-boundary-lt`,`return-true-to-false`,`return-false-to-true`,`logical-and-to-or`,`logical-or-to-and`,`equality-strict-to-loose-neg`,`inequality-to-equality`],oe={"cond-boundary-gt":"`>` → `>=`","cond-boundary-lt":"`<` → `<=`","return-true-to-false":"`return true` → `return false`","return-false-to-true":"`return false` → `return true`","logical-and-to-or":"`&&` → `||`","logical-or-to-and":"`||` → `&&`","equality-strict-to-loose-neg":"`===` → `!==`","inequality-to-equality":"`!==` → `===`"},se=e=>!(!/\.(ts|tsx)$/.test(e)||/(^|\/)(test|tests|__tests__)\//.test(e)||/\.(test|spec|d)\.(ts|tsx)$/.test(e)),ce=e=>{let t=[],n=``;for(let r of e.split(`
`)){if(r.startsWith(`+++ b/`)){n=r.slice(6).trim();continue}if(!n||!se(n))continue;let e=r.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);if(!e)continue;let i=Number(e[1]),a=e[2]===void 0?1:Number(e[2]);a<=0||t.push({file:n,start:i,end:i+a-1})}return t},le=()=>{let e=[process.env.SCOUT_MUTANT_BIN,`mutant`,`${process.env.HOME??``}/.local/bin/mutant`];for(let t of e)if(t)try{return p(t,[`--version`],{stdio:`ignore`,timeout:3e3}),t}catch{}return null},ue=(e,t)=>{let n=(e.mutants??[]).filter(e=>e.status===`survived`),r=new Map;for(let e of n){let t=r.get(e.line)??[];t.push(e),r.set(e.line,t)}let i=[];for(let[n,a]of r.entries()){let r=a.map(e=>oe[e.operator]??e.operator).join(`, `),o=a.map(e=>e.operator).join(`,`),s=a.some(e=>e.operator.startsWith(`cond-boundary`)),c=s?`high`:`medium`;i.push({id:D(`mutate:diff`,`${t.file}:${n}:${o}`),layer:`mutate:diff`,kind:`bug`,severity:c,confidence:.99,impactScore:Math.round(E(c)+(s?22:12)),title:`Surviving mutant at ${t.file}:${n} (${r})`,attribution:`${t.file}:${n} [${o}]`,detail:`Tests still pass when mutating ${t.file}:${n} (${r}). ${e.killed}/${e.total} killed (${Math.round((e.score??0)*100)}% mutation score).`,metric:{name:`mutation_score`,value:Math.round((e.score??0)*100),unit:`%`,threshold:100},fixHint:`Add an assertion in your test suite that fails when ${t.file}:${n} changes ${r}.`,verifySpec:{url:t.url,layer:`mutate:diff`,checkId:`${t.file}:${n}:${o}`,steps:[{repo:t.repo,file:t.file,line:n,operators:o,testCmd:t.testCmd}]}})}return i},de=(e,i)=>{let a=l.join(i.repo,i.file);if(!t(a))return null;let o=l.join(i.repo,`.scout`,`cache`,`mutants`),c=m(`sha256`).update(r(a)).update(`|${i.file}|${i.start??0}-${i.end??0}|${i.operators}|${i.testCmd}`).digest(`hex`).slice(0,20),u=l.join(o,`${c}.json`);if(!i.skipBaseline&&t(u))try{return JSON.parse(r(u,`utf8`))}catch{}let d=[`run`,`--repo`,i.repo,`--file`,i.file,`--operators`,i.operators,`--test`,i.testCmd,`--timeout-ms`,String(i.timeoutMs??2e4),`--json`];i.start&&i.end&&d.push(`--line-range`,`${i.start}-${i.end}`),i.skipBaseline&&d.push(`--skip-baseline`);let f=``;try{f=p(e,d,{encoding:`utf8`,stdio:[`ignore`,`pipe`,`pipe`],timeout:9e4,maxBuffer:0xa00000})}catch(e){f=String(e?.stdout??``)}let h=f.trim();if(!h.startsWith(`{`))return null;try{let e=JSON.parse(h);try{n(o,{recursive:!0}),s(u,JSON.stringify(e))}catch{}return e}catch{return null}},fe=e=>{let t=le();if(!t)return{killed:!1,detail:`mutant binary not found`};let n=de(t,{repo:e.repo,file:e.file,start:e.line,end:e.line,operators:e.operators,testCmd:e.testCmd,skipBaseline:!0});return n?(n.mutants??[]).filter(e=>e.status===`survived`).length===0?{killed:!0,detail:`Mutant at ${e.file}:${e.line} [${e.operators}] killed (${n.killed}/${n.total}).`}:{killed:!1,detail:`Mutant at ${e.file}:${e.line} [${e.operators}] still survives.`}:{killed:!1,detail:`mutant run produced no JSON output`}},pe=(e,n,i)=>{if(i){let n=l.join(e,i);return t(n)?[{file:i,start:1,end:r(n,`utf8`).split(`
`).length}]:[]}let a=[[`diff`,`-U0`,`${n}...HEAD`],[`diff`,`-U0`,`HEAD`],[`diff`,`-U0`]];for(let t of a)try{let n=ce(p(`git`,t,{cwd:e,encoding:`utf8`,timeout:1e4}));if(n.length>0)return n}catch{}return[]},me={id:`mutate:diff`,kind:`bug`,needs:[],run:async e=>{let n=e.mutateRepo,r=e.mutateTestCmd;if(!n||!r||!t(n))return[];let i=le();if(!i)return[];let a=pe(n,e.mutateBase??`HEAD~1`,e.mutateFile??null);if(a.length===0)return[];let o=ae.join(`,`),s=[],c=0;for(let t of a){if(c>=25)break;let a=de(i,{repo:n,file:t.file,start:t.start,end:t.end,testCmd:r,operators:o});a&&(c+=a.total,s.push(...ue(a,{repo:n,file:t.file,testCmd:r,url:e.url})))}return s}},he=h(f),ge=[{name:`scout_sweep`,description:`Run Scout's pluggable bug, performance, leak, security, and formal spec layers against a live URL and return ranked findings with verify IDs.`,inputSchema:{type:`object`,properties:{url:{type:`string`,description:`Target URL to sweep`},pack:{type:`string`,enum:[`fast`,`deep`,`perf`,`bugs`,`a11y`,`chaos`,`agent`,`frontier`,`mutate`,`all`],description:`Layer pack (default: fast)`},layers:{type:`array`,items:{type:`string`},description:`Explicit layer IDs (e.g. cdp:coverage, perf:trace, perf:wire, perf:boot, perf:renders, mem:leaks, spec:spock)`},inject:{type:`boolean`,description:`Inject Scout WebMCP harness zero-install (default: true)`},spock:{type:`string`,description:`Optional path to a .spock formal specification file`},spockMap:{type:`string`,description:`Optional path to a state/action mapper .mjs module for Spock`},semguard:{type:`string`,description:`Optional repo root directory to check with local semguard`},throttle:{type:`string`,description:`Optional CDP throttle spec, e.g. cpu=4,net=fast3g`}},required:[`url`]}},{name:`scout_verify`,description:`Re-check a single finding ID from .scout/findings/<id>.json in ~2s and report FIXED or STILL_FAILING.`,inputSchema:{type:`object`,properties:{id:{type:`string`,description:`Finding ID (e.g. f_ea213231) or path to receipt JSON`}},required:[`id`]}},{name:`scout_bench`,description:`Benchmark real browser load, FCP, CLS, transfer bytes, and blocking time with optional CPU/network throttling and A/B diff.`,inputSchema:{type:`object`,properties:{url:{type:`string`,description:`Target URL to benchmark`},vs:{type:`string`,description:`Optional baseline URL for A/B delta comparison`},throttle:{type:`string`,description:`Optional throttle spec, e.g. cpu=4,net=fast3g`},runs:{type:`number`,description:`Number of runs (default: 3)`},inject:{type:`boolean`,description:`Inject Scout harness zero-install (default: true)`}},required:[`url`]}},{name:`scout_ab`,description:`Run alternating A B / B A sweeps with host contention sampling and MAD noise-floor filtering to detect real regressions without laptop flakiness.`,inputSchema:{type:`object`,properties:{urlA:{type:`string`,description:`Baseline URL (A)`},urlB:{type:`string`,description:`Candidate URL (B)`},pairs:{type:`number`,description:`Number of alternating pairs (default: 2 => A B B A)`},pack:{type:`string`,enum:[`perf`,`fast`,`deep`,`bugs`,`a11y`],description:`Layer pack (default: perf)`}},required:[`urlA`,`urlB`]}},{name:`scout_hunt`,description:`Explore a page's semantic state machine with fault injection and delta-debug shrink failures to minimal repro steps.`,inputSchema:{type:`object`,properties:{url:{type:`string`,description:`Target URL to fuzz`},auto:{type:`boolean`,description:`Auto-discover controls and actions (default: true)`},steps:{type:`number`,description:`Max exploration steps (default: 10)`},inject:{type:`boolean`,description:`Inject Scout harness zero-install (default: true)`}},required:[`url`]}}],_e=(e,t)=>{if(e===`scout_sweep`){let e=[`sweep`,String(t.url??``),`--json`];return t.inject!==!1&&e.push(`--inject`),typeof t.pack==`string`&&t.pack&&e.push(`--pack`,t.pack),Array.isArray(t.layers)&&t.layers.length>0&&e.push(`--layers`,t.layers.map(String).join(`,`)),typeof t.spock==`string`&&t.spock&&e.push(`--spock`,t.spock),typeof t.spockMap==`string`&&t.spockMap&&e.push(`--spock-map`,t.spockMap),typeof t.semguard==`string`&&t.semguard&&e.push(`--semguard`,t.semguard),typeof t.throttle==`string`&&t.throttle&&e.push(`--throttle`,t.throttle),e}if(e===`scout_verify`)return[`verify`,String(t.id??``),`--json`];if(e===`scout_bench`){let e=[`bench`,String(t.url??``),`--json`];return t.inject!==!1&&e.push(`--inject`),typeof t.vs==`string`&&t.vs&&e.push(`--vs`,t.vs),typeof t.throttle==`string`&&t.throttle&&e.push(`--throttle`,t.throttle),typeof t.runs==`number`&&Number.isFinite(t.runs)&&e.push(`--runs`,String(Math.round(t.runs))),e}if(e===`scout_hunt`){let e=[`hunt`,String(t.url??``),`--json`];return t.inject!==!1&&e.push(`--inject`),t.auto!==!1&&e.push(`--auto`),typeof t.steps==`number`&&Number.isFinite(t.steps)&&e.push(`--steps`,String(Math.round(t.steps))),e}if(e===`scout_ab`){let e=String(t.urlA??``).trim(),n=String(t.urlB??``).trim();if(!e||!n)throw Error(`scout_ab requires 'urlA' and 'urlB'`);let r=[`ab`,e,n,`--json`,`--inject`];return typeof t.pairs==`number`&&Number.isFinite(t.pairs)&&r.push(`--pairs`,String(Math.max(1,Math.round(t.pairs)))),typeof t.pack==`string`&&t.pack&&r.push(`--pack`,t.pack),r}throw Error(`Unknown Scout MCP tool: ${e}`)},ve=async(e,t)=>{let n=e.id??null;if(e.method===`notifications/initialized`)return null;if(e.method===`initialize`)return{jsonrpc:`2.0`,id:n,result:{protocolVersion:`2024-11-05`,capabilities:{tools:{}},serverInfo:{name:`scout`,version:`0.1.0`}}};if(e.method===`ping`)return{jsonrpc:`2.0`,id:n,result:{}};if(e.method===`tools/list`)return{jsonrpc:`2.0`,id:n,result:{tools:ge}};if(e.method===`tools/call`){let r=String(e.params?.name??``),i=e.params?.arguments&&typeof e.params.arguments==`object`?e.params.arguments:{};try{let e=await t(_e(r,i));return{jsonrpc:`2.0`,id:n,result:{content:[{type:`text`,text:e.stdout||JSON.stringify({exitCode:e.exitCode})}],isError:e.exitCode>=2}}}catch(e){return{jsonrpc:`2.0`,id:n,result:{content:[{type:`text`,text:e instanceof Error?e.message:String(e)}],isError:!0}}}}return{jsonrpc:`2.0`,id:n,error:{code:-32601,message:`Method not found: ${e.method}`}}},ye=e=>new Promise(t=>{let n=async t=>{try{let{stdout:n}=await he(process.execPath,[e,...t],{encoding:`utf8`,env:process.env,timeout:11e4,maxBuffer:0xa00000});return{stdout:n.trim(),exitCode:0}}catch(e){let t=String(e?.stdout??``).trim(),n=String(e?.stderr??``).trim();return{stdout:t||n||String(e?.message??e),exitCode:Number(e?.code??1)}}},r=g({input:process.stdin,crlfDelay:1/0}),i=0,a=!1,o=()=>{a&&i===0&&t()};r.on(`line`,e=>{let t=e.trim();if(!t)return;let r;try{r=JSON.parse(t)}catch{process.stdout.write(`${JSON.stringify({jsonrpc:`2.0`,id:null,error:{code:-32700,message:`Parse error`}})}\n`);return}i++,ve(r,n).then(e=>{e&&process.stdout.write(`${JSON.stringify(e)}\n`)}).finally(()=>{i--,o()})}),r.on(`close`,()=>{a=!0,o()})}),be=e=>{if(e.length===0)return 0;let t=[...e].sort((e,t)=>e-t),n=Math.floor(t.length/2);return t.length%2==1?t[n]:(t[n-1]+t[n])/2},xe=(e,t)=>be(e.map(e=>Math.abs(e-t))),Se=(e,t,n)=>{let r=Number(be(e).toFixed(1)),i=Number(be(t).toFixed(1)),a=Number(xe(e,r).toFixed(1)),o=Number(xe(t,i).toFixed(1)),s=Number(Math.max(n,2.5*Math.max(a,o)).toFixed(1)),c=Number((i-r).toFixed(1));return{medianA:r,medianB:i,madA:a,madB:o,noiseFloor:s,delta:c,verdict:c>s?`regressed`:c<-s?`improved`:`noise`}},Ce=()=>new Promise(e=>{let t=performance.now();setTimeout(()=>{e(Math.max(0,Math.round(performance.now()-t-20)))},20)}),we=e=>{let t=[];for(let n=0;n<Math.max(1,e);n++)n%2==0?t.push(`A`,`B`):t.push(`B`,`A`);return t},Te=async(e,t,n,r={})=>{let i=Math.max(1,r.pairs??2),a=r.maxLagMs??40,o=we(i),s=[],l=Math.max(1,c.cpus().length);for(let r=0;r<o.length;r++){let i=o[r],u=i===`A`?e:t,d=await Ce(),f=await n(u),p=await Ce(),m=Number((c.loadavg()[0]??0).toFixed(2)),h=Math.max(d,p),g=h>a||m>l*1.5;s.push({round:r+1,side:i,url:u,durationMs:f.durationMs,findingsCount:f.findingsCount,loadAvg1m:m,eventLoopLagMs:h,noisy:g})}let u=s.filter(e=>e.side===`A`&&!e.noisy),d=s.filter(e=>e.side===`B`&&!e.noisy),f=u.length>0?u:s.filter(e=>e.side===`A`),p=d.length>0?d:s.filter(e=>e.side===`B`),m=Se(f.map(e=>e.durationMs),p.map(e=>e.durationMs),150),h=Se(f.map(e=>e.findingsCount),p.map(e=>e.findingsCount),.5),g=h.verdict===`noise`?m.verdict:h.verdict;return{urlA:e,urlB:t,pairs:i,schedule:o,noisyRounds:s.filter(e=>e.noisy).length,samples:s,durationMs:m,findingsCount:h,verdict:g}},Ee=e=>{if(!t(e))return[];if(o(e).isFile())return[e];let n=[],r=e=>{for(let t of i(e)){if(t===`node_modules`||t===`.git`||t===`.scout`||t===`dist`)continue;let i=l.join(e,t);o(i).isDirectory()?r(i):/\.(ts|tsx|js|jsx|mjs|html|svelte)$/.test(t)&&n.push(i)}};return r(e),n},De=e=>{let t=e.id.replace(/[^a-zA-Z0-9_-]/g,``);if(e.layer===`sec:taint`){let n=/insertAdjacentHTML/i.test(e.attribution),r=/attr:aria-label/i.test(e.attribution),i=n?`\\.insertAdjacentHTML\\s*\\(`:r?`setAttribute\\s*\\(\\s*['"]aria-label['"]`:`\\.innerHTML\\s*=`,a=n?`no-tainted-insertAdjacentHTML`:r?`no-tainted-aria-label`:`no-tainted-innerHTML`;return{id:`ratchet_${t}`,originFindingId:e.id,originLayer:e.layer,kind:`static-pattern`,summary:`Permanent static guard [${a}] from ${e.id}: ${e.title}`,pattern:i,artifactName:`${t}.json`,artifactContent:JSON.stringify({id:`ratchet_${t}`,rule:a,originFindingId:e.id,pattern:i,fixHint:e.fixHint??`Sanitize or replace unsafe DOM sink.`},null,2)}}if(e.layer===`chaos:race`){let n=/double_submit/i.test(e.attribution),r=n?[`model RatchetDoubleSubmit_${t} {`,`  var in_flight: Int = 0`,`  var orders: Int = 0`,`  action submit() {`,`    require(in_flight == 0)`,`    in_flight = in_flight + 1`,`    orders = orders + 1`,`  }`,`  action settle() {`,`    require(in_flight > 0)`,`    in_flight = in_flight - 1`,`  }`,`  invariant single_in_flight: in_flight <= 1`,`}`].join(`
`):[`model RatchetSeqGuard_${t} {`,`  var req_seq: Int = 0`,`  var rendered_seq: Int = 0`,`  action send() { req_seq = req_seq + 1 }`,`  action apply(s: Int) {`,`    require(s >= rendered_seq)`,`    rendered_seq = s`,`  }`,`  invariant monotonic_render: rendered_seq <= req_seq`,`}`].join(`
`);return{id:`ratchet_${t}`,originFindingId:e.id,originLayer:e.layer,kind:`spock-invariant`,summary:`Permanent Spock invariant from ${e.id}: ${e.title}`,pattern:n?`addEventListener\\s*\\(\\s*['"]click['"]`:`fetch\\s*\\(`,artifactName:`${t}.spock`,artifactContent:r}}return{id:`ratchet_${t}`,originFindingId:e.id,originLayer:e.layer,kind:`static-pattern`,summary:`Permanent static guard from ${e.id}: ${e.title}`,pattern:`javascript:|\\.innerHTML\\s*=`,artifactName:`${t}.json`,artifactContent:JSON.stringify({id:`ratchet_${t}`,originFindingId:e.id},null,2)}},Oe=(e,t)=>{let n=new RegExp(t,`g`),i=0;for(let t of Ee(e)){let e=r(t,`utf8`).match(n);e&&(i+=e.length)}return i},ke=e=>{let t=e.filter(e=>e.pattern);return`import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const RULES = ${JSON.stringify(t,null,2)};

const walk = (dir, out = []) => {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".git" || name === ".scout" || name === "dist") continue;
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (/\\.(ts|tsx|js|jsx|mjs|html|svelte)$/.test(name)) out.push(full);
  }
  return out;
};

export default {
  id: "ratchet:guards",
  kind: "bug",
  needs: [],
  async run(ctx) {
    const findings = [];
    const files = walk(process.cwd());
    for (const rule of RULES) {
      const re = new RegExp(rule.pattern);
      for (const file of files) {
        const text = readFileSync(file, "utf8");
        if (re.test(text)) {
          findings.push({
            id: rule.id,
            layer: "ratchet:guards",
            kind: "bug",
            severity: "high",
            confidence: 0.99,
            impactScore: 92,
            title: "Ratchet regression: " + rule.summary,
            attribution: path.relative(process.cwd(), file),
            detail: "Admitted ratchet guard (" + rule.originFindingId + ") fired on " + path.relative(process.cwd(), file),
            fixHint: "Fix regression caught by permanent guard " + rule.id
          });
          break;
        }
      }
    }
    return findings;
  }
};
`},Ae=e=>{let i=De(e.finding),a=i.pattern??``,o=a?Oe(e.beforePath,a):0,c=a?Oe(e.afterPath,a):0;if(o===0)return{admitted:!1,reason:`REJECTED (vacuous guard): synthesized guard did not fire on pre-fix target (${e.beforePath}).`,guard:i,beforeHits:o,afterHits:c,manifestPath:null,layerPath:null};if(c>0)return{admitted:!1,reason:`REJECTED (still failing): synthesized guard still fired ${c}x on post-fix target (${e.afterPath}).`,guard:i,beforeHits:o,afterHits:c,manifestPath:null,layerPath:null};let u=l.join(e.cwd,`.scout`,`ratchet`),d=l.join(e.cwd,`.scout`,`layers`);n(u,{recursive:!0}),n(d,{recursive:!0});let f=l.join(u,i.artifactName);s(f,i.artifactContent);let p=l.join(u,`manifest.json`),m=(t(p)?JSON.parse(r(p,`utf8`)):[]).filter(e=>e.id!==i.id);m.push({id:i.id,originFindingId:i.originFindingId,originLayer:i.originLayer,kind:i.kind,summary:i.summary,...i.pattern?{pattern:i.pattern}:{},artifactPath:l.relative(e.cwd,f),admittedAt:new Date().toISOString(),hitCount:o}),s(p,JSON.stringify(m,null,2));let h=l.join(d,`ratchet.mjs`);return s(h,ke(m)),{admitted:!0,reason:`ADMITTED: guard fired ${o}x on pre-fix and 0x on post-fix; installed into .scout/layers/ratchet.mjs.`,guard:i,beforeHits:o,afterHits:c,manifestPath:p,layerPath:h}},je=e=>({schemaVersion:1,id:`cap_${m(`sha256`).update(`${e.url}|${e.seed}|${e.findings.map(e=>e.id).join(`,`)}`).digest(`hex`).slice(0,10)}`,createdAt:new Date().toISOString(),url:e.url,seed:e.seed,layers:e.layers,storage:e.storage,trace:e.trace,findings:e.findings.map(e=>({id:e.id,layer:e.layer,severity:e.severity,title:e.title}))}),Me=(e,t,r)=>{let i=r?l.resolve(r):l.join(e,`.scout`,`capsules`,`${t.id}.json`);return n(l.dirname(i),{recursive:!0}),s(i,JSON.stringify(t,null,2)),i},Ne=e=>JSON.parse(r(l.resolve(e),`utf8`)),Pe=e=>`${e.type}:${JSON.stringify(e.payload)}`,Fe=(e,t,n)=>{let r=t.findings.map(e=>e.id).sort(),i=n.findings.map(e=>e.id).sort(),a=Math.max(t.trace.length,n.trace.length);for(let o=0;o<a;o++){let a=t.trace[o],s=n.trace[o];if(!a||!s||Pe(a)!==Pe(s))return{capsuleId:e,deterministic:!1,firstDivergenceIndex:o+1,summary:`NONDETERMINISTIC DIVERGENCE at trace event #${o+1}: run1=${a?a.type:`EOF`} vs run2=${s?s.type:`EOF`}`,run1FindingIds:r,run2FindingIds:i}}return JSON.stringify(r)===JSON.stringify(i)?{capsuleId:e,deterministic:!0,firstDivergenceIndex:null,summary:`DETERMINISTIC REPRO (${t.trace.length} identical trace events, ${r.length} finding(s) matched across both replays).`,run1FindingIds:r,run2FindingIds:i}:{capsuleId:e,deterministic:!1,firstDivergenceIndex:a+1,summary:`NONDETERMINISTIC FINDINGS: run1=[${r.join(`,`)}] vs run2=[${i.join(`,`)}]`,run1FindingIds:r,run2FindingIds:i}},Ie=`(() => {
  if (window.__SCOUT_CLOCK__) return;
  const RealDate = window.Date;
  const realSetTimeout = window.setTimeout.bind(window);
  const realClearTimeout = window.clearTimeout.bind(window);
  const realSetInterval = window.setInterval.bind(window);
  const realClearInterval = window.clearInterval.bind(window);
  let installed = false;
  let nowMs = RealDate.now();
  let nextTimerId = 1;
  const timers = new Map();

  const makeRng = (seedStr) => {
    let h = 2166136261;
    for (let i = 0; i < seedStr.length; i++) {
      h ^= seedStr.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    let a = h >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  class VirtualDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(installed ? nowMs : RealDate.now());
      else super(...args);
    }
    static now() {
      return installed ? nowMs : RealDate.now();
    }
  }

  window.__SCOUT_CLOCK__ = {
    install(epochMs, seedStr) {
      installed = true;
      nowMs = typeof epochMs === "number" ? epochMs : RealDate.now();
      window.Date = VirtualDate;
      if (seedStr) {
        const rng = makeRng(String(seedStr));
        Math.random = rng;
      }
      window.setTimeout = (fn, delay, ...args) => {
        const d = Math.max(0, Number(delay) || 0);
        if (d < 5000) return realSetTimeout(fn, d, ...args);
        const id = nextTimerId++;
        timers.set(id, { id, fn, args, dueAt: nowMs + d, interval: null });
        return id;
      };
      window.clearTimeout = (id) => {
        timers.delete(id);
        realClearTimeout(id);
      };
      window.setInterval = (fn, delay, ...args) => {
        const d = Math.max(10, Number(delay) || 10);
        if (d < 5000) return realSetInterval(fn, d, ...args);
        const id = nextTimerId++;
        timers.set(id, { id, fn, args, dueAt: nowMs + d, interval: d });
        return id;
      };
      window.clearInterval = (id) => {
        timers.delete(id);
        realClearInterval(id);
      };
      return { installed: true, nowMs };
    },
    advance(deltaMs) {
      const target = nowMs + Math.max(0, Number(deltaMs) || 0);
      let fired = 0;
      let guard = 0;
      const errors = [];
      while (guard++ < 64) {
        let next = null;
        for (const t of timers.values()) {
          if (t.dueAt <= target && (!next || t.dueAt < next.dueAt)) next = t;
        }
        if (!next) break;
        nowMs = next.dueAt;
        if (next.interval) {
          next.dueAt = nowMs + next.interval;
        } else {
          timers.delete(next.id);
        }
        fired++;
        if (typeof next.fn === "function") {
          try {
            next.fn(...next.args);
          } catch (err) {
            errors.push(err && err.message ? err.name + ": " + err.message : String(err));
          }
        }
      }
      nowMs = target;
      return { nowMs, fired, pending: timers.size, errors };
    },
    now() {
      return installed ? nowMs : RealDate.now();
    }
  };
})();`,Le=(e,t)=>{let n=m(`sha256`).update(`${e}:${t}`).digest(`hex`).slice(0,8),r=parseInt(n,16)>>>0;return()=>{r=r+0x6d2b79f5>>>0;let e=Math.imul(r^r>>>15,1|r);return e=e+Math.imul(e^e>>>7,61|e)^e,((e^e>>>14)>>>0)/4294967296}},Re=()=>{let e=[],t=Date.now();return{emit(n,r={}){e.push({seq:e.length+1,tsMs:Date.now()-t,type:n,payload:r})},read(t){return t?e.filter(e=>e.type===t):e.slice()}}},ze=(e,t,n)=>({async install(r=17672256e5){n.emit(`clock:install`,{epochMs:r,seed:t}),await e.evaluate(({ep:e,sd:t})=>{let n=window.__SCOUT_CLOCK__;n&&n.install(e,t)},{ep:r,sd:t}).catch(()=>{})},async advance(t){let r=await e.evaluate(e=>{let t=window.__SCOUT_CLOCK__;return t?t.advance(e):{nowMs:Date.now(),fired:0,pending:0,errors:[]}},t).catch(()=>({nowMs:Date.now(),fired:0,pending:0,errors:[]}));return n.emit(`clock:advance`,{deltaMs:t,fired:r.fired,pending:r.pending,errors:r.errors.length}),r},async now(){return await e.evaluate(()=>{let e=window.__SCOUT_CLOCK__;return e?e.now():Date.now()}).catch(()=>Date.now())}}),Be=(e,t)=>{let n=[],r=[],i=0;return{pool:{async spawn(a={}){let o=a.sameContext!==!1,s=e.context(),c=s?.browser?.(),l;if(o||!c)l=await s.newPage();else{let e=await c.newContext();r.push(e),l=await e.newPage()}n.push(l);let u=await l.context().newCDPSession(l).catch(()=>null),d=`actor_${++i}`;return t.emit(`actor:spawn`,{id:d,sameContext:o}),{id:d,page:l,cdp:u,async close(){await l.close().catch(()=>{})}}}},cleanup:async()=>{for(let e of n)await e.close().catch(()=>{});for(let e of r)await e.close().catch(()=>{})}}},Ve=(e,t)=>{let n=[],r=[],i=e=>{n.push(e),t.emit(`target:attached`,{type:e.type,url:e.url});for(let t of r)t(e)};try{e.on?.(`worker`,e=>i({type:`worker`,url:String(e?.url?.()??``)})),e.on?.(`frameattached`,e=>i({type:`iframe`,url:String(e?.url?.()??``)})),e.context?.()?.on?.(`serviceworker`,e=>i({type:`serviceworker`,url:String(e?.url?.()??``)}))}catch{}return{list(){return n.slice()},onAttached(e){r.push(e)}}},He=async(e,t)=>{let n=await e.evaluate(e=>{if(e===`storage`){let e=[];try{for(let t=0;t<localStorage.length;t++){let n=localStorage.key(t);n&&e.push([n,localStorage.getItem(n)??``])}}catch{}return e.sort((e,t)=>e[0].localeCompare(t[0])),JSON.stringify(e)}if(e===`styles`){let e=getComputedStyle(document.body),t=getComputedStyle(document.documentElement),n=document.querySelectorAll(`[inert]`).length;return JSON.stringify({bodyOverflow:e.overflow,bodyOverflowY:e.overflowY,bodyPointerEvents:e.pointerEvents,htmlOverflow:t.overflow,inertCount:n})}if(e===`dom`){let e=Array.from(document.querySelectorAll(`main, h1, h2, button, a[href], [role='dialog'], [aria-selected='true']`)).slice(0,80).map(e=>`${e.tagName}:${e.getAttribute(`aria-selected`)??``}:${(e.textContent??``).trim().slice(0,32)}`);return JSON.stringify(e)}let t=Array.from(document.querySelectorAll(`h1,h2,h3,button,a[href],input,select,textarea,[role='tab'],[role='dialog'],[aria-selected],[aria-expanded]`)).slice(0,100).map(e=>`${e.getAttribute(`role`)||e.tagName.toLowerCase()}|${(e.getAttribute(`aria-label`)||e.textContent||``).trim().slice(0,40)}|s=${e.getAttribute(`aria-selected`)??``}|e=${e.getAttribute(`aria-expanded`)??``}|v=${(e.value??``).slice(0,24)}`);return JSON.stringify(t)},t).catch(()=>`[]`);return{kind:t,hash:m(`sha256`).update(n).digest(`hex`).slice(0,16),raw:n}},Ue=async e=>await e.evaluate(()=>{let e={},t={};try{for(let t=0;t<localStorage.length;t++){let n=localStorage.key(t);n&&(e[n]=localStorage.getItem(n)??``)}}catch{}try{for(let e=0;e<sessionStorage.length;e++){let n=sessionStorage.key(e);n&&(t[n]=sessionStorage.getItem(n)??``)}}catch{}return{url:location.href,localStorage:e,sessionStorage:t}}).catch(()=>({url:``,localStorage:{},sessionStorage:{}})),We=async(e,t)=>{await e.evaluate(e=>{try{localStorage.clear();for(let[t,n]of Object.entries(e.localStorage))localStorage.setItem(t,n)}catch{}try{sessionStorage.clear();for(let[t,n]of Object.entries(e.sessionStorage))sessionStorage.setItem(t,n)}catch{}},t).catch(()=>{})},Ge=async(e,t=150)=>{await e.waitForTimeout(t).catch(()=>{}),await e.evaluate(()=>new Promise(e=>requestAnimationFrame(()=>requestAnimationFrame(()=>e())))).catch(()=>{})},Ke=[`dom`,`fetch`,`network`,`keyboard`,`viewport`,`multipage`,`clock`,`targets`],qe=(e,t)=>{let n=Re(),{pool:r,cleanup:i}=Be(e,n);return{trace:n,cleanupActors:i,fields:{seed:t,rng:e=>Le(t,e),clock:ze(e,t,n),actors:r,targets:Ve(e,n),trace:n,quiesce:t=>Ge(e,t),digest:t=>He(e,t),snapshot:()=>Ue(e),restore:t=>We(e,t)}}},Je=async e=>{let t=e.findings.some(e=>e.severity===`critical`||e.severity===`high`);if(!e.explicitPath&&(e.noReceipts||!t))return null;let n=await Ue(e.page),r=je({url:e.url,seed:e.seed,layers:e.layers.map(e=>e.id),storage:n,trace:e.trace.read(),findings:e.findings});return Me(e.cwd,r,e.explicitPath)},Ye=async e=>{let t=Ne(e.capFile),n=e.resolveLayers(e.allLayers,null,[...t.layers]),r=Date.now(),i=async()=>{let r={collector:null},i=await e.openPage(t.url,async({page:t,cdp:i})=>{r.collector=e.attachNetwork(t);let a=new Set(Ke);i&&a.add(`cdp`);for(let e of n)e.beforeNavigate&&e.needs.every(e=>a.has(e))&&await e.beforeNavigate({page:t,cdp:i,capabilities:a}).catch(()=>{})}),a=qe(i.page,t.seed);try{await i.page.waitForTimeout(350);let o=new Set(Ke);i.cdp&&o.add(`cdp`);let{findings:s}=await e.runLayers(n,{url:t.url,page:i.page,cdp:i.cdp,callTool:i.callTool,capabilities:o,networkLog:r.collector?.networkLog??[],wsEvents:r.collector?.wsEvents??[],consoleLog:r.collector?.consoleLog??[],pageErrors:r.collector?.pageErrors??[],...a.fields,discoveredActions:[]},[]);return{trace:a.trace.read(),findings:s}}finally{await a.cleanupActors(),await i.finish()}},a=await i(),o=await i();return{capsule:t,comparison:Fe(t.id,a,o),durationMs:Date.now()-r}},Xe=()=>{let e=[],t=new Set,n=n=>{let r=`${n.rule}:${n.selector}`;t.has(r)||(t.add(r),e.push(n))},r=e=>{if(e.classList.contains(`sr-only`))return!0;let t=getComputedStyle(e);if(t.clip===`rect(0px, 0px, 0px, 0px)`||t.clipPath===`inset(50%)`)return!0;let n=e.getBoundingClientRect();return n.width<=1&&n.height<=1&&t.overflow===`hidden`},i=e=>{let t=getComputedStyle(e);if(t.display===`none`||t.visibility===`hidden`||Number(t.opacity)<.05||e.closest(`[inert], [aria-hidden='true']`))return!1;let n=e.getBoundingClientRect();return n.width>0&&n.height>0},a=e=>{let t=e.tagName.toLowerCase(),n=e.getAttribute(`data-testid`);return n?`${t}[data-testid="${n}"]`:e.id?`${t}#${e.id}`:`${t}${typeof e.className==`string`&&e.className.trim()?`.`+e.className.trim().split(/\s+/).slice(0,2).join(`.`):``}`.slice(0,56)},o=e=>{let t=e.getAttribute(`aria-label`);if(t&&t.trim())return t.trim();let n=e.getAttribute(`aria-labelledby`);if(n){let e=n.split(/\s+/).map(e=>document.getElementById(e)?.textContent?.trim()??``).filter(Boolean);if(e.length>0)return e.join(` `)}if(e.id){let t=document.querySelector(`label[for="${CSS.escape(e.id)}"]`);if(t?.textContent?.trim())return t.textContent.trim()}let r=e.closest(`label`);if(r?.textContent?.trim())return r.textContent.trim();let i=e.getAttribute(`title`);if(i&&i.trim())return i.trim();let a=e.querySelector(`img[alt]`)?.getAttribute(`alt`);return a&&a.trim()?a.trim():(e.textContent??``).trim()||``},s=e=>{let t=e.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/i);if(!t)return null;let n=1;return t[4]!==void 0&&(n=t[4].endsWith(`%`)?parseFloat(t[4])/100:parseFloat(t[4])),[Number(t[1]),Number(t[2]),Number(t[3]),Number.isFinite(n)?n:1]},c=(e,t,n)=>{let r=[e,t,n].map(e=>{let t=e/255;return t<=.03928?t/12.92:((t+.055)/1.055)**2.4});return .2126*r[0]+.7152*r[1]+.0722*r[2]},l=(e,t)=>{let n=c(e[0],e[1],e[2]),r=c(t[0],t[1],t[2]),i=Math.max(n,r),a=Math.min(n,r);return(i+.05)/(a+.05)},u=e=>{let t=e;for(;t;){let e=getComputedStyle(t),n=e.backgroundImage||``;if(n.includes(`gradient(`)){let e=n.match(/rgba?\([^)]+\)/g)??[];for(let t of e){let e=s(t);if(e&&e[3]>=.85)return[e[0],e[1],e[2]]}}let r=s(e.backgroundColor);if(r&&r[3]>=.85)return[r[0],r[1],r[2]];t=t.parentElement}return[255,255,255]};(document.documentElement.getAttribute(`lang`)?.trim()??``)||n({rule:`html-has-lang`,criterion:`WCAG 3.1.1`,severity:`medium`,selector:`html`,title:`Missing lang attribute on <html>`,detail:`Document root <html> has no lang attribute; screen readers cannot select the right voice.`,fixHint:`Add lang="en" (or the page language) to <html>.`}),(document.title||``).trim()||n({rule:`document-title`,criterion:`WCAG 2.4.2`,severity:`medium`,selector:`head > title`,title:`Missing non-empty <title>`,detail:`Document has no non-empty <title> element.`,fixHint:`Set a descriptive <title> for the page.`}),!document.querySelector(`main, [role='main']`)&&(document.body?.innerText?.trim().length??0)>80&&n({rule:`landmark-main`,criterion:`WCAG 1.3.1`,severity:`medium`,selector:`body`,title:`Missing <main> landmark`,detail:`Page has no <main> or role="main" landmark for keyboard/screen-reader skip navigation.`,fixHint:`Wrap the primary page content in a <main> element.`});let d=Array.from(document.querySelectorAll(`img`)),f=0;for(let e of d){if(!i(e))continue;let t=e.getAttribute(`role`);if(t!==`presentation`&&t!==`none`&&!e.hasAttribute(`alt`)&&(f++,f<=3)){let t=(e.getAttribute(`src`)??``).slice(0,48);n({rule:`image-alt`,criterion:`WCAG 1.1.1`,severity:`high`,selector:a(e),title:`Image missing alt attribute (${t||a(e)})`,detail:`Visible <img> has no alt attribute. Use alt="..." for informative images or alt="" for decorative ones.`,fixHint:`Add an alt attribute to ${a(e)}.`})}}let p=Array.from(document.querySelectorAll(`button, a[href], [role='button'], [role='link'], [role='tab']`)),m=0,h=0;for(let e of p){if(!i(e))continue;let t=o(e);t||(m++,m<=3&&n({rule:`button-name`,criterion:`WCAG 4.1.2`,severity:`high`,selector:a(e),title:`Interactive ${e.tagName.toLowerCase()} has no accessible name`,detail:`${a(e)} has no visible text, aria-label, aria-labelledby, title, or img alt.`,fixHint:`Add visible text or aria-label="..." to ${a(e)}.`}));let s=e.getBoundingClientRect();!(e.tagName===`A`&&e.closest(`p, li, dd, blockquote`))&&!r(e)&&(s.width<24||s.height<24)&&(h++,h<=2&&n({rule:`target-size`,criterion:`WCAG 2.5.8`,severity:`medium`,selector:a(e),title:`Undersized touch target (${Math.round(s.width)}x${Math.round(s.height)}px < 24px) on "${(t||a(e)).slice(0,28)}"`,detail:`${a(e)} measures ${Math.round(s.width)}x${Math.round(s.height)}px, below WCAG 2.2 AA minimum 24x24px.`,fixHint:`Increase padding or min-w/min-h on ${a(e)} to at least 24x24px.`}))}let g=Array.from(document.querySelectorAll(`input:not([type='hidden']):not([type='submit']):not([type='button']):not([type='reset']), select, textarea`)),_=0;for(let e of g)i(e)&&(o(e)||(_++,_<=3&&n({rule:`form-label`,criterion:`WCAG 1.3.1`,severity:`high`,selector:a(e),title:`Form control missing label (${a(e)})`,detail:`${a(e)} has no associated <label>, aria-label, or aria-labelledby (placeholder alone is not a label).`,fixHint:`Associate a <label for="..."> or add aria-label="..." on ${a(e)}.`})));let v=new Map;for(let e of Array.from(document.querySelectorAll(`[id]`))){let t=e.id;t&&v.set(t,(v.get(t)??0)+1)}let y=Array.from(v.entries()).filter(([,e])=>e>1);if(y.length>0){let e=y.slice(0,3).map(([e,t])=>`#${e} (${t}x)`).join(`, `);n({rule:`duplicate-id`,criterion:`WCAG 4.1.1`,severity:`medium`,selector:`#${y[0][0]}`,title:`Duplicate DOM id(s): ${e}`,detail:`Multiple elements share the same id (${e}), breaking aria-labelledby and label[for] associations.`,fixHint:`Make every DOM id unique.`})}let b=Array.from(document.querySelectorAll(`h1, h2, h3, h4, h5, h6`)).filter(i),x=0;for(let e of b){let t=Number(e.tagName.slice(1));if(x>0&&t-x>1){n({rule:`heading-order`,criterion:`WCAG 1.3.1`,severity:`medium`,selector:a(e),title:`Skipped heading level: <h${x}> -> <h${t}>`,detail:`Heading "${(e.textContent??``).trim().slice(0,40)}" jumps from h${x} to h${t}.`,fixHint:`Use <h${x+1}> instead of <h${t}> or insert the intermediate heading.`});break}x=t}let S=Array.from(document.querySelectorAll(`button, a[href], h1, h2, h3, p, label`)).slice(0,120),C=0;for(let e of S){if(!i(e)||r(e))continue;let t=(e.textContent??``).trim();if(!t||t.length>160)continue;let o=getComputedStyle(e),c=s(o.color);if(!c||c[3]<.7)continue;let d=u(e),f=l([c[0],c[1],c[2]],d),p=parseFloat(o.fontSize)||14,m=Number(o.fontWeight)||400,h=p>=24||p>=18.66&&m>=700?3:4.5;f<h-.15&&(C++,C<=3&&n({rule:`color-contrast`,criterion:`WCAG 1.4.3`,severity:f<3?`high`:`medium`,selector:a(e),title:`Low contrast ${f.toFixed(2)}:1 (min ${h}:1) on "${t.slice(0,28)}"`,detail:`${a(e)} renders rgb(${c[0]},${c[1]},${c[2]}) on rgb(${d[0]},${d[1]},${d[2]}) (${f.toFixed(2)}:1 < ${h}:1).`,fixHint:`Darken foreground or lighten background on ${a(e)} to reach >= ${h}:1.`}))}return e},Ze={id:`a11y:wcag`,kind:`bug`,needs:[`dom`],run:async e=>(await e.page.evaluate(Xe).catch(()=>[])).map(t=>({id:D(`a11y:wcag`,`${t.rule}:${t.selector}`),layer:`a11y:wcag`,kind:`bug`,severity:t.severity,confidence:.95,impactScore:Math.round(E(t.severity)+(t.severity===`high`?18:8)),title:`[${t.criterion}] ${t.title}`,attribution:`${t.rule} on ${t.selector}`,detail:t.detail,fixHint:t.fixHint,verifySpec:{url:e.url,layer:`a11y:wcag`,checkId:`${t.rule}:${t.selector}`}}))},Qe=`(() => {
  if (window.__SCOUT_MUT__) return;
  let count = 0;
  let startedAt = performance.now();
  const byTarget = new Map();
  const describeEl = (node) => {
    const el = node && node.nodeType === 1 ? node : node && node.parentElement;
    if (!el || !el.tagName) return "document";
    const tag = el.tagName.toLowerCase();
    const id = el.id ? "#" + el.id : "";
    const cls = typeof el.className === "string" && el.className.trim()
      ? "." + el.className.trim().split(/\\s+/).slice(0, 2).join(".")
      : "";
    return (tag + id + cls).slice(0, 48);
  };
  const mo = new MutationObserver((records) => {
    for (const r of records) {
      count++;
      const kind = r.type === "attributes" ? "attr:" + (r.attributeName || "?") : r.type;
      const key = kind + " on " + describeEl(r.target);
      byTarget.set(key, (byTarget.get(key) || 0) + 1);
    }
  });
  const start = () => {
    if (document.documentElement) {
      mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    }
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
  window.__SCOUT_MUT__ = {
    reset() {
      count = 0;
      startedAt = performance.now();
      byTarget.clear();
    },
    read() {
      const elapsedMs = Math.max(100, Math.round(performance.now() - startedAt));
      const top = Array.from(byTarget.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([target, n]) => ({ target, count: n }));
      return { count, elapsedMs, ratePerSec: Math.round((count * 1000) / elapsedMs), top };
    }
  };
})();`,$e=async e=>{let t=await e.send(`Performance.getMetrics`).catch(()=>({metrics:[]})),n={};for(let e of t.metrics??[])n[e.name]=e.value;return n},et={id:`mem:leaks`,kind:`both`,needs:[`cdp`,`dom`],beforeNavigate:async({page:e,cdp:t})=>{await e.addInitScript(Qe),t&&await t.send(`Performance.enable`).catch(()=>{})},run:async e=>{let t=[];if(!e.cdp)return t;await e.page.waitForTimeout(150),await e.page.evaluate(()=>{window.__SCOUT_MUT__?.reset()}),await e.page.waitForTimeout(450);let n=await e.page.evaluate(()=>{let e=window;return e.__SCOUT_MUT__?e.__SCOUT_MUT__.read():{count:0,elapsedMs:450,ratePerSec:0,top:[]}}).catch(()=>({count:0,elapsedMs:450,ratePerSec:0,top:[]}));if(n.ratePerSec>=120){let r=n.top.map(e=>`${e.count}x ${e.target}`).join(`, `),i=n.top[0]?.target??`documentElement MutationObserver`;t.push({id:D(`mem:leaks`,`idle-dom-mutation-storm:${i}`),layer:`mem:leaks`,kind:`perf`,severity:n.ratePerSec>=400?`high`:`medium`,confidence:.94,impactScore:Math.round(E(n.ratePerSec>=400?`high`:`medium`)+20),title:`Idle DOM mutation storm: ${n.ratePerSec} mutations/sec with no user input`,attribution:r||i,detail:`Observed ${n.count} DOM mutations during a ${n.elapsedMs}ms true-idle window (${n.ratePerSec}/sec). Top culprits: ${r||`unknown`}.`,metric:{name:`idle_mutations_per_sec`,value:n.ratePerSec,unit:`mut/s`,threshold:120},fixHint:`Sleep rAF/timer loops when settled on ${i}.`,verifySpec:{url:e.url,layer:`mem:leaks`,checkId:`idle-dom-mutation-storm:${i}`,baselineValue:n.ratePerSec}})}let r=e.discoveredActions.slice(0,2),i=r.length>0?[]:await e.page.evaluate(()=>Array.from(document.querySelectorAll(`button:not([disabled])`)).filter(e=>{let t=e.getBoundingClientRect(),n=(e.textContent||e.getAttribute(`aria-label`)||``).trim();return t.width>4&&t.height>4&&!/delete|remove|logout|sign out|send|submit/i.test(n)}).slice(0,2).map(e=>(e.id?`#${e.id}`:``)||`button:has-text(${JSON.stringify((e.textContent||``).trim().slice(0,24))})`)).catch(()=>[]);if(r.length===0&&i.length===0)return t;let a=async()=>{if(r.length>0){for(let t of r)await e.callTool(`diag_action`,{name:t.name,params:t.examples?.[0]??{}}).catch(()=>{});await e.callTool(`diag_action`,{name:`__reset__`}).catch(()=>{})}else for(let t of i)await e.page.locator(t).first().click({timeout:1e3}).catch(()=>{})};await a(),await e.page.waitForTimeout(120),await e.cdp.send(`HeapProfiler.collectGarbage`).catch(()=>{});let o=await $e(e.cdp),s=[];for(let t=0;t<3;t++){await a(),await e.cdp.send(`HeapProfiler.collectGarbage`).catch(()=>{});let t=await $e(e.cdp);s.push({nodes:t.Nodes??0,listeners:t.JSEventListeners??0,heap:t.JSHeapUsedSize??0})}let c=s[s.length-1]??{nodes:o.Nodes??0,listeners:o.JSEventListeners??0,heap:o.JSHeapUsedSize??0},l=Math.round(c.nodes-(o.Nodes??0)),u=Math.round(c.listeners-(o.JSEventListeners??0)),d=Number(((c.heap-(o.JSHeapUsedSize??0))/1048576).toFixed(2)),f=s.length>=3&&s[0].nodes>(o.Nodes??0)&&s[2].nodes>s[1].nodes,p=s.length>=3&&s[0].listeners>(o.JSEventListeners??0)&&s[2].listeners>s[1].listeners;if(l>=200&&f||u>=45&&p||d>=10){let n=l>=600||u>=120||d>=20?`high`:`medium`;t.push({id:D(`mem:leaks`,`post-gc-retention`),layer:`mem:leaks`,kind:`bug`,severity:n,confidence:.94,impactScore:Math.round(E(n)+Math.min(40,l/25+u/4)),title:`Monotonic post-GC leak across 3 cycles: +${l} DOM nodes, +${u} listeners, +${d}MB heap`,attribution:r.length>0?r.map(e=>e.name).join(` -> `):i.join(` -> `),detail:`After warmup + 3 identical cycles and forced GC, retained Nodes grew monotonically ${o.Nodes??0}->${s.map(e=>Math.round(e.nodes)).join(`->`)}, JSEventListeners ${o.JSEventListeners??0}->${s.map(e=>Math.round(e.listeners)).join(`->`)}, JSHeap +${d}MB.`,metric:{name:`leaked_nodes_3x`,value:l,unit:`nodes`,threshold:200},repro:r.map(e=>`warmup + 3x ${e.name} + reset`),fixHint:`Clean up event listeners, intervals, and detached DOM references in component unmount / $effect cleanup.`,verifySpec:{url:e.url,layer:`mem:leaks`,checkId:`post-gc-retention`,baselineValue:l}})}return t}},tt=/(eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})/,nt=/\b(navigate-to|block-all-mixed-content|plugin-types|referrer)\b/gi,rt={id:`sec:hygiene`,kind:`bug`,needs:[`dom`,`network`],run:async e=>{let t=[],n=new Set;for(let t of e.networkLog){if(!t.csp)continue;let e=t.csp.match(nt);if(e)for(let r of e)n.add(`${r.toLowerCase()} on ${O(t.url)}`)}for(let t of e.consoleLog)/Unrecognized Content-Security-Policy directive/i.test(t.text)&&n.add(t.text.slice(0,100));if(n.size>0){let r=Array.from(n);t.push({id:D(`sec:hygiene`,`deprecated-csp:${r[0]}`),layer:`sec:hygiene`,kind:`bug`,severity:`low`,confidence:.98,impactScore:E(`low`)+10,title:`Deprecated/unrecognized CSP directive (${r.length})`,attribution:r[0],detail:`Browser rejected/ignored CSP directive(s): ${r.slice(0,3).join(`; `)}.`,fixHint:`Remove deprecated CSP tokens (e.g. navigate-to) or replace with supported fetch/navigation directives.`,verifySpec:{url:e.url,layer:`sec:hygiene`,checkId:`deprecated-csp:${r[0]}`}})}if(e.url.startsWith(`https://`)){let n=e.networkLog.filter(e=>e.url.startsWith(`http://`)&&!e.url.startsWith(`http://127.0.0.1`)&&!e.url.startsWith(`http://localhost`));n.length>0&&t.push({id:D(`sec:hygiene`,`mixed-content:${O(n[0].url)}`),layer:`sec:hygiene`,kind:`bug`,severity:`high`,confidence:.99,impactScore:E(`high`)+20,title:`Mixed insecure HTTP subresource(s) on HTTPS page (${n.length})`,attribution:n[0].url,detail:`Loaded insecure ${n[0].url} from HTTPS page ${e.url}.`,fixHint:`Upgrade subresource URLs to https://.`,verifySpec:{url:e.url,layer:`sec:hygiene`,checkId:`mixed-content:${O(n[0].url)}`}})}let r=await e.page.evaluate(()=>{let e=[],t=/(eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})/;t.test(location.href)&&e.push(`window.location`);try{for(let n=0;n<localStorage.length;n++){let r=localStorage.key(n),i=r&&localStorage.getItem(r)||``;r&&t.test(i)&&e.push(`localStorage[${r}]`)}}catch{}return{secretLocations:e,jsLinks:Array.from(document.querySelectorAll(`a[href^='javascript:']`)).map(e=>(e.textContent||e.getAttribute(`href`)||``).trim().slice(0,40)).slice(0,3)}}).catch(()=>({secretLocations:[],jsLinks:[]}));r.secretLocations.length>0&&t.push({id:D(`sec:hygiene`,`client-secret:${r.secretLocations[0]}`),layer:`sec:hygiene`,kind:`bug`,severity:`critical`,confidence:.95,impactScore:E(`critical`)+25,title:`Secret-shaped token exposed in ${r.secretLocations.join(`, `)}`,attribution:r.secretLocations[0],detail:`Found JWT/API key pattern in client-readable storage/URL (${r.secretLocations.join(`, `)}).`,fixHint:`Move session tokens into HttpOnly, Secure cookies instead of URL params or localStorage.`,verifySpec:{url:e.url,layer:`sec:hygiene`,checkId:`client-secret:${r.secretLocations[0]}`}}),r.jsLinks.length>0&&t.push({id:D(`sec:hygiene`,`javascript-href`),layer:`sec:hygiene`,kind:`bug`,severity:`medium`,confidence:.98,impactScore:E(`medium`)+5,title:`javascript: href link(s) found (${r.jsLinks.length})`,attribution:r.jsLinks[0],detail:`Found clickable javascript: URI(s): ${r.jsLinks.join(`, `)}.`,fixHint:`Replace javascript: links with <button type='button'> and event listeners.`,verifySpec:{url:e.url,layer:`sec:hygiene`,checkId:`javascript-href`}});let i=await e.callTool(`diag_state`,{}).catch(()=>null);return i&&tt.test(JSON.stringify(i))&&t.push({id:D(`sec:hygiene`,`unredacted-webmcp-secret`),layer:`sec:hygiene`,kind:`bug`,severity:`high`,confidence:.95,impactScore:E(`high`)+25,title:`Unredacted secret-shaped token in diag_state output`,attribution:`window.__SCOUT__.diag_state`,detail:`diag_state returned a JWT or API key value without redaction.`,fixHint:`Ensure secret keys are scrubbed or matched by Scout's secret key pattern before returning state.`,verifySpec:{url:e.url,layer:`sec:hygiene`,checkId:`unredacted-webmcp-secret`}}),t}},it={id:`ui:matrix`,kind:`bug`,needs:[`dom`,`viewport`,`keyboard`],run:async e=>{let t=[],n=e.page.viewportSize()??{width:1280,height:800};try{await e.page.setViewportSize({width:390,height:844}),await e.page.waitForTimeout(300);let n=await e.page.evaluate(()=>{let e=Math.max(0,Math.round(document.documentElement.scrollWidth-window.innerWidth)),t=[];for(let e of Array.from(document.querySelectorAll(`button, a[href], input, select`))){let n=getComputedStyle(e);if(n.display===`none`||n.visibility===`hidden`||Number(n.opacity)<.05||e.closest(`[inert], [aria-hidden='true']`))continue;let r=e.getBoundingClientRect();if(!(r.width<8||r.height<8)&&r.right>window.innerWidth+8&&r.left<window.innerWidth){let n=(e.getAttribute(`aria-label`)||e.textContent||e.tagName).trim().slice(0,40);t.push(`${n} (+${Math.round(r.right-window.innerWidth)}px)`)}}return{overflowPx:e,offscreenControls:t.slice(0,4)}}).catch(()=>({overflowPx:0,offscreenControls:[]}));n.overflowPx>4&&t.push({id:D(`ui:matrix`,`mobile-390-overflow`),layer:`ui:matrix`,kind:`bug`,severity:n.overflowPx>=40?`high`:`medium`,confidence:.96,impactScore:E(n.overflowPx>=40?`high`:`medium`)+15,title:`Mobile horizontal overflow at 390x844: +${n.overflowPx}px`,attribution:n.offscreenControls[0]||`viewport 390x844`,detail:`At 390px mobile viewport, scrollWidth exceeds innerWidth by ${n.overflowPx}px.${n.offscreenControls.length?` Protruding controls: ${n.offscreenControls.join(`, `)}`:``}`,metric:{name:`mobile_overflow_px`,value:n.overflowPx,unit:`px`,threshold:4},repro:[`Resize viewport to 390x844`],fixHint:`Add min-w-0, flex-wrap, or overflow-x-auto on wide grids/code blocks/header rows.`,verifySpec:{url:e.url,layer:`ui:matrix`,checkId:`mobile-390-overflow`,baselineValue:n.overflowPx}})}finally{await e.page.setViewportSize(n).catch(()=>{}),await e.page.waitForTimeout(200)}let r=[];for(let t=0;t<12;t++){await e.page.keyboard.press(`Tab`).catch(()=>{});let t=await e.page.evaluate(()=>{let e=document.activeElement;if(!e||e===document.body)return`BODY`;let t=e.getBoundingClientRect(),n=e.id?`#${e.id}`:``,r=(e.getAttribute(`aria-label`)||e.textContent||``).trim().slice(0,24);return`${e.tagName}${n}:${r}@${Math.round(t.x)},${Math.round(t.y)}`}).catch(()=>`BODY`);r.push(t)}let i=r.filter(e=>e!==`BODY`);if(i.length>=6){let n=new Set(i),r=await e.page.evaluate(()=>{let e=!!document.querySelector(`[role='dialog']:not([hidden]), dialog[open]`),t=Array.from(document.querySelectorAll(`a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex='0']`)).filter(e=>{let t=getComputedStyle(e);if(t.display===`none`||t.visibility===`hidden`||Number(t.opacity)<.05||e.closest(`[inert], [aria-hidden='true']`))return!1;let n=e.getBoundingClientRect();return n.width>4&&n.height>4}),n=document.activeElement,r=n?`${n.tagName} ${n.getAttribute(`aria-label`)||``} ${n.className||``}`:``,i=!!(n&&/terminal|xterm/i.test(r));return{hasOpenModal:e,focusableCount:t.length,isTerminalInput:i}}).catch(()=>({hasOpenModal:!1,focusableCount:0,isTerminalInput:!1}));n.size===1&&!r.hasOpenModal&&!r.isTerminalInput&&r.focusableCount>=2&&t.push({id:D(`ui:matrix`,`keyboard-focus-trap:${i[0]}`),layer:`ui:matrix`,kind:`bug`,severity:`high`,confidence:.9,impactScore:E(`high`)+15,title:`Keyboard Tab focus trap on ${i[0]}`,attribution:i[0],detail:`Pressing Tab 12 times stayed stuck on ${i[0]} with no modal open.`,repro:[`Press Tab 12 times from initial load`],fixHint:`Do not preventDefault() on Tab or force focus back onto one control outside an active dialog.`,verifySpec:{url:e.url,layer:`ui:matrix`,checkId:`keyboard-focus-trap:${i[0]}`}})}let a=await e.page.evaluate(()=>{let e=[],t=new Set,n=Array.from(document.querySelectorAll(`[role="tablist"], div, nav`));for(let r of n){if(t.has(r))continue;let n=Array.from(r.children).filter(e=>e.tagName===`BUTTON`||e.getAttribute(`role`)===`tab`);if(n.length<2||n.length>6)continue;let i=getComputedStyle(r);if(!/flex|grid/.test(i.display))continue;let a=n.map(e=>e.getBoundingClientRect());if(a.some(e=>e.width<12||e.height<12||e.height>64)||!a.every(e=>Math.abs(e.top-a[0].top)<=6))continue;let o=n.map(e=>(e.textContent||e.getAttribute(`aria-label`)||``).trim());if(o.some(e=>!e||/delete|remove|logout|sign out|submit|pay|run|reset/i.test(e)))continue;t.add(r);let s=n.map((e,t)=>{let n=a[t],r=e.getAttribute(`data-testid`),i=r?`[data-testid=${JSON.stringify(r)}]`:`button:has-text(${JSON.stringify(o[t])})`;return{label:o[t],selector:i,top:Math.round(n.top+window.scrollY),left:Math.round(n.left+window.scrollX),height:Math.round(n.height)}});if(e.push({groupId:o.join(` | `),buttons:s}),e.length>=3)break}return e}).catch(()=>[]);for(let n of a){for(let r of n.buttons.slice(1)){let i=await e.page.evaluate(({firstSel:e,activeSel:t})=>{let n=document.querySelector(e),r=document.querySelector(t);if(!n||!r)return null;let i=n.getBoundingClientRect(),a=r.getBoundingClientRect();return{firstTop:Math.round(i.top+window.scrollY),firstLeft:Math.round(i.left+window.scrollX),activeTop:Math.round(a.top+window.scrollY)}},{firstSel:n.buttons[0].selector,activeSel:r.selector}).catch(()=>null);if(!i)continue;await e.page.locator(r.selector).first().click({timeout:1200}).catch(()=>{}),await e.page.waitForTimeout(80);let a=await e.page.evaluate(({firstSel:e,activeSel:t})=>{let n=document.querySelector(e),r=document.querySelector(t);if(!n||!r)return null;let i=n.getBoundingClientRect(),a=r.getBoundingClientRect();return{firstTop:Math.round(i.top+window.scrollY),firstLeft:Math.round(i.left+window.scrollX),activeTop:Math.round(a.top+window.scrollY)}},{firstSel:n.buttons[0].selector,activeSel:r.selector}).catch(()=>null);if(!a)continue;let o=Math.max(Math.abs(a.firstTop-i.firstTop),Math.abs(a.activeTop-i.activeTop)),s=Math.abs(a.firstLeft-i.firstLeft);if(o>=8||s>=24){t.push({id:D(`ui:matrix`,`menu-layout-shift:${n.groupId}:${r.label}`),layer:`ui:matrix`,kind:`bug`,severity:o>=24||s>=60?`high`:`medium`,confidence:.96,impactScore:Math.round(E(o>=24||s>=60?`high`:`medium`)+Math.min(35,o)),title:`Menu layout shift on "${r.label}": tab bar jumped ${o}px vertically, ${s}px horizontally`,attribution:`${r.selector} in [${n.groupId}]`,detail:`Clicking "${r.label}" shifted the switcher bar from (${i.firstLeft}, ${i.firstTop}) to (${a.firstLeft}, ${a.firstTop}) — dynamic sibling text likely wrapped the flex header onto a second line.`,metric:{name:`menu_shift_px`,value:Math.max(o,s),unit:`px`,threshold:8},repro:[`Open ${e.url}`,`Click "${r.label}" (${r.selector})`],fixHint:`Give the switcher its own non-wrapping header row or reserve fixed width/height so sibling subtitle length cannot wrap the menu.`,verifySpec:{url:e.url,layer:`ui:matrix`,checkId:`menu-layout-shift:${n.groupId}:${r.label}`,baselineValue:Math.max(o,s)}});break}}await e.page.locator(n.buttons[0].selector).first().click({timeout:1e3}).catch(()=>{})}return t}},at=[{layerId:`a11y:wcag`,faultName:`unnamed-button + missing-alt + low-contrast`,layer:Ze,seed:async e=>{await e.page.evaluate(()=>{let e=document.createElement(`div`);e.id=`__scout_seed_a11y`,e.style.cssText=`position:fixed;top:4px;left:4px;z-index:2147483647;background:#ffffff;padding:4px;`;let t=document.createElement(`button`);t.id=`__scout_seed_unnamed_btn`,t.type=`button`,t.style.cssText=`width:14px;height:14px;padding:0;background:#ffffff;color:#d4d4d4;`;let n=document.createElement(`img`);n.id=`__scout_seed_noalt_img`,n.src=`data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20'/>`,n.width=20,n.height=20,e.append(t,n),document.body.appendChild(e)})},cleanup:async e=>{await e.page.evaluate(()=>document.getElementById(`__scout_seed_a11y`)?.remove()).catch(()=>{})},matches:e=>e.some(e=>/missing alt|no accessible name|Undersized|Low contrast/i.test(e))},{layerId:`ui:matrix`,faultName:`horizontal-overflow-2200px`,layer:it,seed:async e=>{await e.page.evaluate(()=>{let e=document.createElement(`div`);e.id=`__scout_seed_overflow`,e.style.cssText=`position:absolute;top:0;left:0;width:2200px;height:8px;pointer-events:none;`,document.body.appendChild(e)})},cleanup:async e=>{await e.page.evaluate(()=>document.getElementById(`__scout_seed_overflow`)?.remove()).catch(()=>{})},matches:e=>e.some(e=>/overflow/i.test(e))},{layerId:`sec:hygiene`,faultName:`javascript-uri-link`,layer:rt,seed:async e=>{await e.page.evaluate(()=>{let e=document.createElement(`a`);e.id=`__scout_seed_jslink`,e.href=`javascript:void(0)`,e.textContent=`Seeded Unsafe Link`,document.body.appendChild(e)})},cleanup:async e=>{await e.page.evaluate(()=>document.getElementById(`__scout_seed_jslink`)?.remove()).catch(()=>{})},matches:e=>e.some(e=>/javascript:/i.test(e))},{layerId:`mem:leaks`,faultName:`idle-dom-mutation-storm`,layer:et,seed:async e=>{await e.page.evaluate(()=>{let e=document.createElement(`div`);e.id=`__scout_seed_storm`,e.style.cssText=`width:2px;height:2px;`,document.body.appendChild(e);let t=0;window.__scoutSeedStormTimer=setInterval(()=>{for(let n=0;n<6;n++)e.setAttribute(`data-tick`,String(++t))},16)})},cleanup:async e=>{await e.page.evaluate(()=>{window.__scoutSeedStormTimer&&clearInterval(window.__scoutSeedStormTimer),delete window.__scoutSeedStormTimer,document.getElementById(`__scout_seed_storm`)?.remove()}).catch(()=>{})},matches:e=>e.some(e=>/mutation|storm|idle/i.test(e))}],ot=async(e,t=at)=>{let n=Date.now(),r=[];for(let n of t){let t=Date.now();try{let i=await n.layer.run(e),a=new Set(i.map(e=>e.id));await n.seed(e);let o=await n.layer.run(e),s=o.filter(e=>!a.has(e.id)),c=o.map(e=>e.title),l=s.map(e=>e.title).find(e=>n.matches([e]))??c.find(e=>n.matches([e]))??null;r.push({layerId:n.layerId,faultName:n.faultName,status:l?`SENSITIVE`:`BLIND`,durationMs:Date.now()-t,caughtTitle:l})}catch{r.push({layerId:n.layerId,faultName:n.faultName,status:`ERROR`,durationMs:Date.now()-t,caughtTitle:null})}finally{await n.cleanup(e)}}return{url:e.url,durationMs:Date.now()-n,sensitiveCount:r.filter(e=>e.status===`SENSITIVE`).length,totalProbes:r.length,results:r}},st=e=>{let t=[`scout selftest ${e.url} (${e.durationMs}ms) — ${e.sensitiveCount}/${e.totalProbes} layers SENSITIVE`,``];for(let n of e.results){let e=n.status===`SENSITIVE`?`SENSITIVE`:n.status;t.push(`  [${e.padEnd(9)}] ${n.layerId.padEnd(14)} (${n.durationMs}ms)  fault=${n.faultName}`),n.caughtTitle&&t.push(`              caught: ${n.caughtTitle}`)}return t.join(`
`)},ct=()=>`(() => {
  if (typeof window === "undefined" || window.__SCOUT_PERF__) return;
  const longFrames = [];
  const shifts = [];
  const events = [];
  const actionLatencies = [];
  let totalCls = 0;
  let maxFrameMs = 0;
  let maxBlockingMs = 0;
  let maxEventMs = 0;
  let worstEvent = null;
  let lastProgrammaticInputAt = -1e9;

  const shortUrl = (raw) => {
    if (!raw) return "";
    try {
      const u = new URL(raw, location.origin);
      return (u.origin === location.origin ? "" : u.host) + u.pathname;
    } catch {
      return String(raw).slice(0, 80);
    }
  };

  if (typeof PerformanceObserver === "function") {
    let loafOk = false;
    try {
      const loafObs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const durationMs = Math.round(entry.duration || 0);
          const blockingMs = Math.round(entry.blockingDuration || Math.max(0, durationMs - 50));
          if (durationMs > maxFrameMs) maxFrameMs = durationMs;
          if (blockingMs > maxBlockingMs) maxBlockingMs = blockingMs;
          const scripts = Array.isArray(entry.scripts)
            ? entry.scripts
                .map((s) => ({
                  sourceURL: shortUrl(s.sourceURL || ""),
                  fn: s.sourceFunctionName || "",
                  invoker: String(s.invoker || "").slice(0, 60),
                  durationMs: Math.round(s.duration || 0)
                }))
                .sort((a, b) => b.durationMs - a.durationMs)
                .slice(0, 3)
            : [];
          longFrames.push({ durationMs, blockingMs, atMs: Math.round(entry.startTime || 0), scripts });
          if (longFrames.length > 60) longFrames.shift();
        }
      });
      loafObs.observe({ type: "long-animation-frame", buffered: true });
      loafOk = true;
    } catch {}

    if (!loafOk) {
      try {
        const ltObs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const durationMs = Math.round(entry.duration || 0);
            const blockingMs = Math.max(0, durationMs - 50);
            if (durationMs > maxFrameMs) maxFrameMs = durationMs;
            if (blockingMs > maxBlockingMs) maxBlockingMs = blockingMs;
            longFrames.push({ durationMs, blockingMs, atMs: Math.round(entry.startTime || 0), scripts: [] });
            if (longFrames.length > 60) longFrames.shift();
          }
        });
        ltObs.observe({ type: "longtask", buffered: true });
      } catch {}
    }

    try {
      const clsObs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.hadRecentInput) continue;
          if (entry.startTime - lastProgrammaticInputAt <= 500) continue;
          const v = Number(entry.value || 0);
          if (v <= 0) continue;
          totalCls += v;
          shifts.push({ value: Number(v.toFixed(4)), atMs: Math.round(entry.startTime || 0) });
          if (shifts.length > 30) shifts.shift();
        }
      });
      clsObs.observe({ type: "layout-shift", buffered: true });
    } catch {}

    try {
      const evtObs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const d = Math.round(entry.duration || 0);
          if (d >= maxEventMs) {
            maxEventMs = d;
            worstEvent = { name: entry.name || "event", durationMs: d, atMs: Math.round(entry.startTime || 0) };
          }
          if (d >= 40) {
            events.push({ name: entry.name || "event", durationMs: d, atMs: Math.round(entry.startTime || 0) });
            if (events.length > 30) events.shift();
          }
        }
      });
      evtObs.observe({ type: "event", buffered: true, durationThreshold: 16 });
    } catch {}
  }

  const detectWaterfalls = (entries) => {
    const apis = entries
      .filter((r) => (r.initiatorType === "fetch" || r.initiatorType === "xmlhttprequest") && r.duration >= 15)
      .sort((a, b) => a.startTime - b.startTime);
    const chains = [];
    for (let i = 0; i < apis.length; i++) {
      const chain = [apis[i]];
      let cur = apis[i];
      for (let j = i + 1; j < apis.length; j++) {
        const next = apis[j];
        const gap = next.startTime - cur.responseEnd;
        if (gap >= -5 && gap <= 80 && shortUrl(next.name) !== shortUrl(cur.name)) {
          chain.push(next);
          cur = next;
        }
      }
      if (chain.length >= 3) {
        const totalMs = Math.round(chain[chain.length - 1].responseEnd - chain[0].startTime);
        chains.push({
          length: chain.length,
          totalMs,
          steps: chain.map((c) => shortUrl(c.name) + " (" + Math.round(c.duration) + "ms)")
        });
        i += chain.length - 1;
      }
    }
    return chains.slice(0, 5);
  };

  const p95 = (nums) => {
    if (!nums.length) return 0;
    const sorted = [...nums].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  };

  const snapshot = () => {
    const nav = performance.getEntriesByType("navigation")[0];
    const paints = performance.getEntriesByType("paint");
    const fcp = paints.find((p) => p.name === "first-contentful-paint");
    const resources = performance.getEntriesByType("resource");
    let totalTransferBytes = 0;
    const resRows = [];
    for (const r of resources) {
      const bytes = Number(r.transferSize || r.encodedBodySize || 0);
      totalTransferBytes += bytes;
      resRows.push({
        url: shortUrl(r.name),
        type: r.initiatorType || "other",
        durationMs: Math.round(r.duration || 0),
        transferKb: Number((bytes / 1024).toFixed(1))
      });
    }
    const slowestResources = [...resRows].sort((a, b) => b.durationMs - a.durationMs).slice(0, 6);
    const largestResources = [...resRows].sort((a, b) => b.transferKb - a.transferKb).slice(0, 6);
    const serialWaterfalls = detectWaterfalls(resources);
    const topLongFrames = [...longFrames].sort((a, b) => b.durationMs - a.durationMs).slice(0, 6);
    const domNodes = document.getElementsByTagName("*").length;
    const iframes = document.querySelectorAll("iframe").length;
    const mem = performance.memory && performance.memory.usedJSHeapSize
      ? Number((performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(1))
      : null;
    const actMs = actionLatencies.map((a) => a.paintMs);
    const worstAction = actionLatencies.length
      ? [...actionLatencies].sort((a, b) => b.paintMs - a.paintMs)[0]
      : null;

    const bottlenecks = [];
    const realLongFrames = topLongFrames.filter((f) => {
      const scriptMs = (f.scripts || []).reduce((s, x) => s + (x.durationMs || 0), 0);
      return f.durationMs >= 120 && (scriptMs >= 50 || f.blockingMs >= 250);
    });
    if (realLongFrames[0]) {
      const f = realLongFrames[0];
      const topScript = f.scripts[0];
      const culprit = topScript
        ? (topScript.sourceURL || topScript.invoker || "inline") + (topScript.fn ? "#" + topScript.fn : "") + " (" + topScript.durationMs + "ms)"
        : "main thread script";
      bottlenecks.push({
        kind: "long_animation_frame",
        severity: f.blockingMs >= 200 ? "high" : "medium",
        impactMs: f.durationMs,
        detail: "Long animation frame " + f.durationMs + "ms (blocking " + f.blockingMs + "ms) attributed to " + culprit
      });
    }
    if (serialWaterfalls.length > 0) {
      const w = serialWaterfalls[0];
      bottlenecks.push({
        kind: "serial_waterfall",
        severity: w.totalMs >= 400 ? "high" : "medium",
        impactMs: w.totalMs,
        detail: w.length + "-step serial fetch waterfall (" + w.totalMs + "ms): " + w.steps.join(" -> ")
      });
    }
    if (slowestResources[0] && slowestResources[0].durationMs >= 300) {
      const r = slowestResources[0];
      bottlenecks.push({
        kind: "slow_resource",
        severity: r.durationMs >= 800 ? "high" : "medium",
        impactMs: r.durationMs,
        detail: "Slow " + r.type + " " + r.url + " (" + r.durationMs + "ms, " + r.transferKb + "KB)"
      });
    }
    if (worstAction && worstAction.paintMs >= 100) {
      bottlenecks.push({
        kind: "slow_interaction",
        severity: worstAction.paintMs >= 200 ? "high" : "medium",
        impactMs: worstAction.paintMs,
        detail: "Interaction '" + worstAction.action + "' took " + worstAction.paintMs + "ms to paint"
      });
    }
    if (totalCls > 0.05) {
      bottlenecks.push({
        kind: "layout_shift",
        severity: totalCls > 0.1 ? "high" : "medium",
        impactMs: Math.round(totalCls * 1000),
        detail: "Cumulative layout shift " + totalCls.toFixed(3) + " across " + shifts.length + " shift(s)"
      });
    }
    if (domNodes > 2500) {
      bottlenecks.push({
        kind: "dom_size",
        severity: domNodes > 5000 ? "high" : "medium",
        impactMs: Math.round(domNodes / 20),
        detail: "Large live DOM: " + domNodes + " nodes" + (iframes ? " (" + iframes + " iframe(s))" : "")
      });
    }
    bottlenecks.sort((a, b) => b.impactMs - a.impactMs);

    return {
      ttfbMs: nav ? Math.round(nav.responseStart - nav.requestStart) : 0,
      domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : 0,
      loadMs: nav ? Math.round(nav.loadEventEnd || performance.now()) : Math.round(performance.now()),
      fcpMs: fcp ? Math.round(fcp.startTime) : null,
      cls: Number(totalCls.toFixed(4)),
      shiftCount: shifts.length,
      maxFrameMs,
      maxBlockingMs,
      longFrameCount: longFrames.length,
      longFrames: topLongFrames,
      maxEventMs,
      worstEvent,
      actionLatencies: [...actionLatencies],
      p95ActionMs: p95(actMs),
      maxActionMs: actMs.length ? Math.max(...actMs) : 0,
      worstAction,
      bootRequests: resources.length,
      totalTransferKb: Number((totalTransferBytes / 1024).toFixed(1)),
      slowestResources,
      largestResources,
      serialWaterfalls,
      domNodes,
      iframes,
      heapMb: mem,
      bottlenecks
    };
  };

  window.__SCOUT_PERF__ = {
    markInput: () => {
      lastProgrammaticInputAt = performance.now();
    },
    recordAction: (action, paintMs) => {
      actionLatencies.push({ action: String(action), paintMs: Math.round(paintMs) });
      if (actionLatencies.length > 60) actionLatencies.shift();
    },
    snapshot
  };
})();`,lt=(e={})=>{let t=JSON.stringify(e.appName??`preview-app`),n=JSON.stringify(e.previewRef??``),r=JSON.stringify(e.gitSha??`preview`),i=!!e.allowMutations;return`${ct()}
(() => {
  if (typeof window === "undefined" || window.__SCOUT__) return;
  const SECRET_RE = /(token|secret|cookie|password|passwd|auth|apikey|api_key|session|jwt|bearer|credit|ssn)/i;
  const redact = (v) => {
    if (v === null || v === undefined) return v;
    if (Array.isArray(v)) return v.map(redact);
    if (typeof v === "object") {
      const o = {};
      for (const [k, val] of Object.entries(v)) o[k] = SECRET_RE.test(k) ? "[REDACTED]" : redact(val);
      return o;
    }
    return v;
  };
  const stable = (v) => {
    if (v === null || typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
    return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}";
  };
  const hashState = (v) => {
    const s = stable(v);
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  };

  let seq = 0;
  const errors = [];
  const network = [];
  const faults = [];
  const deadControls = [];
  const customInvariants = [];
  const customActions = [];
  const initialPath = location.pathname + location.search;

  const origErr = console.error.bind(console);
  console.error = (...args) => {
    errors.push({ id: ++seq, source: "console", message: args.map((a) => typeof a === "string" ? a : JSON.stringify(a)).join(" ").slice(0, 400), timestamp: new Date().toISOString() });
    if (errors.length > 40) errors.shift();
    origErr(...args);
  };
  window.addEventListener("error", (e) => {
    errors.push({ id: ++seq, source: "window", message: String(e.message || "Unhandled error").slice(0, 400), timestamp: new Date().toISOString() });
  });
  window.addEventListener("unhandledrejection", (e) => {
    errors.push({ id: ++seq, source: "rejection", message: String(e.reason || "Unhandled rejection").slice(0, 400), timestamp: new Date().toISOString() });
  });

  if (typeof window.fetch === "function") {
    const origFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const started = performance.now();
      const method = ((init && init.method) || "GET").toUpperCase();
      const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      let safeUrl = rawUrl;
      try {
        const u = new URL(rawUrl, location.origin);
        for (const k of Array.from(u.searchParams.keys())) {
          if (SECRET_RE.test(k)) u.searchParams.set(k, "REDACTED");
        }
        safeUrl = u.pathname + u.search;
      } catch {}

      const idx = faults.findIndex((r) => safeUrl.includes(r.match) || rawUrl.includes(r.match));
      const active = idx >= 0 ? faults[idx] : null;
      if (active && active.once) faults.splice(idx, 1);
      if (active && active.delayMs > 0) await new Promise((r) => setTimeout(r, active.delayMs));
      if (active && active.networkError) {
        network.push({ id: ++seq, method, url: safeUrl, status: 0, ok: false, durationMs: Math.round(performance.now() - started), faultId: active.id, error: "Injected network error" });
        throw new Error("Injected network error (" + active.id + ")");
      }
      if (active && active.status >= 400) {
        const res = new Response(JSON.stringify({ error: "injected_fault_" + active.status, faultId: active.id }), { status: active.status, headers: { "Content-Type": "application/json" } });
        network.push({ id: ++seq, method, url: safeUrl, status: res.status, ok: false, durationMs: Math.round(performance.now() - started), faultId: active.id });
        return res;
      }
      try {
        const res = await origFetch(input, init);
        network.push({ id: ++seq, method, url: safeUrl, rawKey: method + " " + hashState(rawUrl), status: res.status, ok: res.status < 400, durationMs: Math.round(performance.now() - started), atMs: Math.round(started), faultId: active ? active.id : null });
        if (network.length > 80) network.shift();
        return res;
      } catch (err) {
        network.push({ id: ++seq, method, url: safeUrl, status: 0, ok: false, durationMs: Math.round(performance.now() - started), atMs: Math.round(started), faultId: active ? active.id : null, error: String(err) });
        throw err;
      }
    };
  }

  const isVisibleControl = (el) => {
    if (!el || el.closest("[aria-hidden='true'], [inert]")) return false;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.pointerEvents === "none" || parseFloat(style.opacity || "1") <= 0.01) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return false;
    if (rect.bottom <= 0 || rect.top >= window.innerHeight || rect.right <= 0 || rect.left >= window.innerWidth) return false;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let parent = el.parentElement;
    while (parent && parent !== document.body) {
      const ps = getComputedStyle(parent);
      if (ps.visibility === "hidden" || ps.pointerEvents === "none" || parseFloat(ps.opacity || "1") <= 0.01) return false;
      const clipsX = ps.overflowX === "hidden" || ps.overflowX === "clip" || ps.overflowX === "auto" || ps.overflowX === "scroll";
      const clipsY = ps.overflowY === "hidden" || ps.overflowY === "clip" || ps.overflowY === "auto" || ps.overflowY === "scroll";
      if (clipsX || clipsY) {
        const pr = parent.getBoundingClientRect();
        if (clipsX && (cx <= pr.left + 1 || cx >= pr.right - 1)) return false;
        if (clipsY && (cy <= pr.top + 1 || cy >= pr.bottom - 1)) return false;
      }
      parent = parent.parentElement;
    }
    return true;
  };

  const findActiveDialogRoot = () => {
    const candidates = Array.from(document.querySelectorAll("[role='dialog'], [aria-modal='true'], dialog[open]")).filter((el) => {
      if (el.closest("[aria-hidden='true'], [inert]")) return false;
      const st = getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || st.pointerEvents === "none" || parseFloat(st.opacity || "1") <= 0.01) return false;
      const r = el.getBoundingClientRect();
      return r.width > 40 && r.height > 40 && r.right > 0 && r.left < window.innerWidth && r.bottom > 0 && r.top < window.innerHeight;
    });
    return candidates.length ? candidates[candidates.length - 1] : null;
  };

  const findOccludedControls = () => {
    const blocked = [];
    const root = findActiveDialogRoot() || document;
    const els = Array.from(root.querySelectorAll("button, a[href], [role='button'], [data-scout-action]"));
    for (const el of els.slice(0, 60)) {
      if (!isVisibleControl(el)) continue;
      const rect = el.getBoundingClientRect();
      const cx = Math.min(window.innerWidth - 1, Math.max(0, rect.left + rect.width / 2));
      const cy = Math.min(window.innerHeight - 1, Math.max(0, rect.top + rect.height / 2));
      const top = document.elementFromPoint(cx, cy);
      if (top && top !== el && !el.contains(top) && !top.contains(el)) {
        blocked.push((el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40));
      }
    }
    return blocked;
  };

  const findDuplicateFetches = () => {
    const bursts = new Map();
    const dups = [];
    for (const n of network) {
      if (n.method !== "GET" || !n.ok || n.faultId) continue;
      const key = n.rawKey || (n.method + " " + n.url);
      const times = bursts.get(key) || [];
      const recent = times.filter((t) => n.atMs - t <= 2500);
      recent.push(n.atMs);
      bursts.set(key, recent);
      if (recent.length === 2) dups.push(n.method + " " + n.url);
    }
    return dups;
  };

  const DESTRUCTIVE_ACTION_RE = /(sign out|log out|logout|delete|remove|destroy|erase|wipe|pop out|open in new|new window)/i;
  const MUTATING_ACTION_RE = /(retry|regenerate|resend|send|submit|archive|pin|unpin|fork|branch|rename|copy)/i;
  const ALLOW_MUTATIONS = ${i?`true`:`false`};

  const discoverDomActions = () => {
    const out = [];
    const seen = new Set();
    const els = Array.from(document.querySelectorAll("[data-scout-action], [role='tab'], nav button, nav a[href], header button, header a[href]")).sort((a, b) => {
      const aNav = a.tagName === "A" ? 1 : 0;
      const bNav = b.tagName === "A" ? 1 : 0;
      return aNav - bNav;
    });
    for (const el of els) {
      if (!isVisibleControl(el) || el.disabled) continue;
      if (el.tagName === "A" && el.getAttribute("target") === "_blank") continue;
      const explicit = el.getAttribute("data-scout-action");
      const label = (explicit || el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 32);
      if (!label || seen.has(label)) continue;
      if (!explicit && DESTRUCTIVE_ACTION_RE.test(label)) continue;
      if (!explicit && !ALLOW_MUTATIONS && MUTATING_ACTION_RE.test(label)) continue;
      seen.add(label);
      out.push({
        name: "click:" + label,
        description: "Click discovered UI control: " + label,
        examples: [{}],
        run: async () => {
          const sameUrlAnchor = el.tagName === "A" && el.href && el.href.split("#")[0] === location.href.split("#")[0];
          const alreadyActive = el.getAttribute("aria-selected") === "true" || el.getAttribute("aria-current") === "page" || sameUrlAnchor;
          const beforeHref = location.href;
          const beforeNet = network.length;
          const beforeHtml = document.body ? document.body.innerHTML.length : 0;
          const beforeText = document.body ? document.body.innerText : "";
          const beforeDialogs = document.querySelectorAll("[role='dialog'], dialog[open]").length;
          const beforeAria = [el.getAttribute("aria-expanded"), el.getAttribute("aria-pressed"), el.getAttribute("aria-selected")].join("|");
          if (window.__SCOUT_PERF__) window.__SCOUT_PERF__.markInput();
          const t0 = performance.now();
          el.click();
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          if (window.__SCOUT_PERF__) window.__SCOUT_PERF__.recordAction("click:" + label, performance.now() - t0);
          await new Promise((r) => setTimeout(r, 260));
          const afterHref = location.href;
          const afterNet = network.length;
          const afterHtml = document.body ? document.body.innerHTML.length : 0;
          const afterText = document.body ? document.body.innerText : "";
          const afterDialogs = document.querySelectorAll("[role='dialog'], dialog[open]").length;
          const afterAria = [el.getAttribute("aria-expanded"), el.getAttribute("aria-pressed"), el.getAttribute("aria-selected")].join("|");
          const effectObserved =
            afterHref !== beforeHref ||
            afterNet !== beforeNet ||
            afterHtml !== beforeHtml ||
            afterText !== beforeText ||
            afterDialogs !== beforeDialogs ||
            afterAria !== beforeAria ||
            (document.activeElement && document.activeElement !== document.body && document.activeElement !== el && document.activeElement.matches("input, textarea, select, [role='dialog']"));
          if (!alreadyActive && !effectObserved && !deadControls.some((d) => d.label === label)) {
            deadControls.push({ label, tag: el.tagName.toLowerCase(), id: el.id || "" });
          }
          return { clicked: label, pathname: location.pathname, effectObserved };
        }
      });
      if (out.length >= 12) break;
    }
    return out;
  };

  const getState = () => {
    const customState = typeof window.__SCOUT_STATE__ === "function" ? window.__SCOUT_STATE__() : {};
    const overflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth));
    const dialogs = document.querySelectorAll("[role='dialog'], dialog[open]").length;
    const activeTab = document.querySelector("[role='tab'][aria-selected='true']");
    return redact({
      pathname: location.pathname,
      search: location.search,
      title: document.title,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      overflowPx,
      openDialogs: dialogs,
      activeTab: activeTab ? (activeTab.textContent || "").trim().slice(0, 40) : null,
      errorCount: errors.length,
      failedFetchCount: network.filter((n) => !n.ok).length,
      ...customState
    });
  };

  const controlLabel = (el) => (el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.textContent || el.tagName).trim().slice(0, 40);

  const findClippedFocusRing = () => {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return null;
    if (!el.matches("input, textarea, select, button, a[href], [tabindex]")) return null;
    if (!isVisibleControl(el)) return null;
    const cs = getComputedStyle(el);
    const ow = cs.outlineStyle && cs.outlineStyle !== "none" ? (parseFloat(cs.outlineWidth) || 0) : 0;
    const oo = parseFloat(cs.outlineOffset) || 0;
    const outlineOutset = ow > 0 ? Math.max(0, ow + oo) : 0;
    let shadowOutset = 0;
    if (cs.boxShadow && cs.boxShadow !== "none" && !cs.boxShadow.includes("inset")) {
      const m = cs.boxShadow.match(/0px\\s+0px\\s+(\\d+(?:\\.\\d+)?)px\\s+(\\d+(?:\\.\\d+)?)px/);
      if (m) shadowOutset = (parseFloat(m[1]) || 0) + (parseFloat(m[2]) || 0);
    }
    const ringOutset = Math.max(outlineOutset, shadowOutset);
    if (ringOutset < 1.5) return null;
    const r = el.getBoundingClientRect();
    let cur = el.parentElement;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const pcs = getComputedStyle(cur);
      const clipX = /hidden|auto|scroll|clip/.test(pcs.overflowX || pcs.overflow || "");
      const clipY = /hidden|auto|scroll|clip/.test(pcs.overflowY || pcs.overflow || "");
      if (clipX || clipY) {
        const pr = cur.getBoundingClientRect();
        const pad = ringOutset - 0.5;
        const leftGap = r.left - pr.left;
        const rightGap = pr.right - r.right;
        const topGap = r.top - pr.top;
        const bottomGap = pr.bottom - r.bottom;
        if (clipX && leftGap >= -1 && leftGap < pad) return { label: controlLabel(el), side: "left", clearance: Math.round(leftGap), needed: Math.ceil(ringOutset), ancestor: cur.className || cur.tagName.toLowerCase() };
        if (clipX && rightGap >= -1 && rightGap < pad) return { label: controlLabel(el), side: "right", clearance: Math.round(rightGap), needed: Math.ceil(ringOutset), ancestor: cur.className || cur.tagName.toLowerCase() };
        if (clipY && topGap >= -1 && topGap < pad) return { label: controlLabel(el), side: "top", clearance: Math.round(topGap), needed: Math.ceil(ringOutset), ancestor: cur.className || cur.tagName.toLowerCase() };
        if (clipY && bottomGap >= -1 && bottomGap < pad) return { label: controlLabel(el), side: "bottom", clearance: Math.round(bottomGap), needed: Math.ceil(ringOutset), ancestor: cur.className || cur.tagName.toLowerCase() };
      }
      cur = cur.parentElement;
    }
    return null;
  };

  const findOccludedModal = () => {
    const modals = Array.from(document.querySelectorAll("dialog[open], [role='dialog'][aria-modal='true']")).filter((el) => isVisibleControl(el));
    if (modals.length <= 1) return null;
    for (const m of modals) {
      const r = m.getBoundingClientRect();
      const x = Math.min(window.innerWidth - 4, Math.max(4, r.left + r.width / 2));
      const y = Math.min(window.innerHeight - 4, Math.max(4, r.top + Math.min(24, r.height / 2)));
      const hit = document.elementFromPoint(x, y);
      if (hit && !m.contains(hit) && hit !== m) {
        const blocker = hit.closest("dialog[open], [role='dialog'][aria-modal='true']");
        if (blocker && blocker !== m && !blocker.contains(m)) {
          return { occluded: controlLabel(m), blocker: controlLabel(blocker) };
        }
      }
    }
    return null;
  };

  const relLuminance = (rgb) => {
    const m = rgb && rgb.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
    if (!m) return null;
    if (m[4] !== undefined && parseFloat(m[4]) < 0.25) return null;
    const ch = [m[1], m[2], m[3]].map((v) => {
      const c = Number(v) / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };

  const findLowContrastControls = () => {
    const scopeRoot = findActiveDialogRoot() || document.body;
    const nodes = Array.from(scopeRoot.querySelectorAll("button, [role='tab'], a[href]")).slice(0, 60);
    const bad = [];
    for (const el of nodes) {
      if (!isVisibleControl(el) || el.disabled) continue;
      const text = (el.textContent || "").trim();
      if (!text) continue;
      const cs = getComputedStyle(el);
      const l1 = relLuminance(cs.color);
      let bg = cs.backgroundColor;
      let bgImg = cs.backgroundImage;
      let cur = el;
      while (cur && (!bg || bg === "rgba(0, 0, 0, 0)" || bg === "transparent") && (!bgImg || bgImg === "none")) {
        cur = cur.parentElement;
        if (cur) {
          const pcs = getComputedStyle(cur);
          bg = pcs.backgroundColor;
          bgImg = pcs.backgroundImage;
        }
      }
      if ((!bg || bg === "rgba(0, 0, 0, 0)" || bg === "transparent") && bgImg && bgImg !== "none") {
        const stops = bgImg.match(/rgba?\\([^)]+\\)/g);
        if (!stops || stops.length === 0) continue;
        bg = stops[0];
      }
      const l2 = relLuminance(bg);
      if (l1 === null || l2 === null) continue;
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      if (ratio < 3.0) bad.push(text.slice(0, 28) + " (" + ratio.toFixed(2) + ":1)");
    }
    return bad;
  };

  const evaluateInvariants = () => {
    const checks = [];
    for (const def of customInvariants) {
      try {
        checks.push({ id: def.id, title: def.title, severity: def.severity || "high", ...def.check() });
      } catch (err) {
        checks.push({ id: def.id, title: def.title, severity: "high", ok: false, expected: "invariant without error", actual: String(err), detail: "Invariant threw exception." });
      }
    }
    checks.push({
      id: "zero_console_errors",
      title: "Zero console errors or unhandled rejections",
      severity: "high",
      ok: errors.length === 0,
      expected: "0 runtime errors",
      actual: errors.length + " error(s)",
      detail: errors.length === 0 ? "No runtime errors observed." : errors.slice(-3).map((e) => e.source + ": " + e.message).join("; ")
    });
    const failed = network.filter((n) => !n.ok);
    checks.push({
      id: "zero_failed_fetches",
      title: "No failed or swallowed HTTP requests",
      severity: "high",
      ok: failed.length === 0,
      expected: "0 failed fetch requests",
      actual: failed.length + " failed request(s)",
      detail: failed.length === 0 ? "All fetch requests returned 2xx." : failed.slice(-4).map((f) => f.method + " " + f.url + " -> " + (f.status || "ERR")).join("; ")
    });
    const overflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth));
    checks.push({
      id: "no_horizontal_overflow",
      title: "Zero horizontal layout overflow",
      severity: "medium",
      ok: overflowPx <= 2,
      expected: "scrollWidth <= innerWidth (+2px)",
      actual: overflowPx + "px overflow",
      detail: overflowPx <= 2 ? "Document fits viewport cleanly." : "Document overflows horizontally by " + overflowPx + "px."
    });
    const blocked = findOccludedControls();
    checks.push({
      id: "no_occluded_controls",
      title: "Visible primary controls are clickable (not occluded)",
      severity: "medium",
      ok: blocked.length === 0,
      expected: "0 occluded visible controls",
      actual: blocked.length + " occluded control(s)",
      detail: blocked.length === 0 ? "All sampled visible controls pass elementFromPoint." : "Occluded controls: " + blocked.slice(0, 5).join(", ")
    });
    const dupFetches = findDuplicateFetches();
    checks.push({
      id: "no_duplicate_fetches",
      title: "No redundant identical GET bursts within 2.5s",
      severity: "low",
      ok: dupFetches.length === 0,
      expected: "0 duplicate GET bursts",
      actual: dupFetches.length + " duplicate burst(s)",
      detail: dupFetches.length === 0 ? "No duplicate GET requests within 2.5s." : "Duplicate GET bursts: " + dupFetches.slice(0, 4).join(", ")
    });
    const failedMutations = network.filter((n) => !n.ok && n.method !== "GET" && n.method !== "HEAD" && !/\\/api\\/errors\\b/.test(n.url));
    const hasVisibleErrorUi = Boolean(
      document.querySelector("[role='alert'], .text-bad, [data-toast-kind='error'], [data-scout-error]") ||
      /(couldn't|failed|error|unable|unavailable|retry|could not)/i.test((document.body && document.body.innerText) || "")
    );
    checks.push({
      id: "no_silent_mutation_failure",
      title: "Failed write mutations surface visible feedback",
      severity: "high",
      ok: failedMutations.length === 0 || hasVisibleErrorUi,
      expected: "Every failed write surfaces visible error feedback",
      actual: failedMutations.length === 0 ? "0 failed writes" : failedMutations.length + " failed write(s), visibleError=" + hasVisibleErrorUi,
      detail: failedMutations.length === 0
        ? "No failed write mutations."
        : hasVisibleErrorUi
          ? "Failed write surfaced visible feedback."
          : "Silently swallowed failed write(s): " + failedMutations.slice(-3).map((f) => f.method + " " + f.url + " -> " + (f.status || "ERR")).join("; ")
    });
    checks.push({
      id: "no_dead_controls",
      title: "Clicked controls produce an observable state, DOM, URL, or network effect",
      severity: "high",
      ok: deadControls.length === 0,
      expected: "0 dead/no-op controls",
      actual: deadControls.length === 0 ? "0 dead controls" : deadControls.length + " dead control(s)",
      detail: deadControls.length === 0
        ? "Every clicked control produced an observable effect."
        : "No-op control(s) produced zero DOM, URL, or network effect on click: " + deadControls.slice(0, 4).map((d) => "'" + d.label + "'").join(", ")
    });
    const clippedFocus = findClippedFocusRing();
    checks.push({
      id: "no_clipped_focus_ring",
      title: "Focused control ring is not clipped by an overflow ancestor",
      severity: "medium",
      ok: !clippedFocus,
      expected: "Focused control has room for its focus ring inside scroll/overflow containers",
      actual: clippedFocus ? clippedFocus.label + " clipped on " + clippedFocus.side + " (" + clippedFocus.clearance + "px < " + clippedFocus.needed + "px)" : "no clipped focus ring",
      detail: clippedFocus
        ? "Focus ring on '" + clippedFocus.label + "' is clipped on " + clippedFocus.side + " (" + clippedFocus.clearance + "px clearance, needs " + clippedFocus.needed + "px inside " + clippedFocus.ancestor + ")."
        : "Focused control ring is unclipped."
    });
    const occludedModal = findOccludedModal();
    checks.push({
      id: "no_occluded_modal",
      title: "No open modal is hidden behind another modal",
      severity: "high",
      ok: !occludedModal,
      expected: "Every open modal dialog is reachable and not hidden behind another dialog",
      actual: occludedModal ? "'" + occludedModal.occluded + "' occluded by '" + occludedModal.blocker + "'" : "0 occluded modals",
      detail: occludedModal
        ? "Modal '" + occludedModal.occluded + "' is open behind '" + occludedModal.blocker + "' (unreachable & traps Escape)."
        : "No occluded modal dialogs."
    });
    const lowContrast = findLowContrastControls();
    checks.push({
      id: "no_low_contrast_controls",
      title: "Visible text buttons meet >= 3.0:1 contrast",
      severity: "medium",
      ok: lowContrast.length === 0,
      expected: "All visible text controls >= 3.0:1 contrast",
      actual: lowContrast.length === 0 ? "all controls >= 3.0:1" : lowContrast.length + " low-contrast control(s)",
      detail: lowContrast.length === 0 ? "All sampled visible controls meet contrast floor." : "Low-contrast controls: " + lowContrast.slice(0, 4).join(", ")
    });
    const perfSnap = window.__SCOUT_PERF__ ? window.__SCOUT_PERF__.snapshot() : null;
    if (perfSnap) {
      checks.push({
        id: "no_layout_shift",
        title: "Cumulative layout shift stays <= 0.1",
        severity: "medium",
        ok: perfSnap.cls <= 0.1,
        expected: "CLS <= 0.1",
        actual: "CLS=" + perfSnap.cls + " (" + perfSnap.shiftCount + " shift(s))",
        detail: perfSnap.cls <= 0.1 ? "Layout remained stable." : "Cumulative layout shift reached " + perfSnap.cls + " across " + perfSnap.shiftCount + " shift(s)."
      });
    }
    return checks;
  };

  const getAllActions = () => [...customActions, ...discoverDomActions()];
  const ref = ${n} || location.host;

  const callTool = async (name, input = {}) => {
    if (name === "diag_state") {
      const state = getState();
      return { appName: ${t}, previewRef: ref, redacted: true, stateHash: hashState(state), state };
    }
    if (name === "diag_perf") {
      const perf = window.__SCOUT_PERF__ ? window.__SCOUT_PERF__.snapshot() : null;
      return { appName: ${t}, previewRef: ref, perf };
    }
    if (name === "diag_health") {
      const failed = network.filter((n) => !n.ok);
      const perf = window.__SCOUT_PERF__ ? window.__SCOUT_PERF__.snapshot() : null;
      return {
        appName: ${t},
        previewRef: ref,
        gitSha: ${r},
        errorCount: errors.length,
        failedFetchCount: failed.length,
        activeFaultCount: faults.length,
        overflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
        perf: perf ? { cls: perf.cls, maxFrameMs: perf.maxFrameMs, maxBlockingMs: perf.maxBlockingMs, p95ActionMs: perf.p95ActionMs, bootRequests: perf.bootRequests, totalTransferKb: perf.totalTransferKb, domNodes: perf.domNodes } : null,
        errors: errors.slice(-10),
        failedFetches: failed.slice(-10),
        recentFetches: network.slice(-10)
      };
    }
    if (name === "diag_invariants") {
      const checks = evaluateInvariants();
      const failing = checks.filter((c) => !c.ok);
      return { appName: ${t}, previewRef: ref, stateHash: hashState(getState()), ok: failing.length === 0, passedCount: checks.length - failing.length, failingCount: failing.length, failingIds: failing.map((c) => c.id), checks };
    }
    if (name === "diag_actions") {
      return { appName: ${t}, previewRef: ref, supportsReset: true, actions: getAllActions().map((a) => ({ name: a.name, description: a.description, examples: a.examples || [{}] })) };
    }
    if (name === "diag_action") {
      const actionName = String(input.name || "");
      if (actionName === "__reset__") {
        errors.length = 0;
        network.length = 0;
        faults.length = 0;
        deadControls.length = 0;
        try {
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        } catch {}
        await new Promise((r) => setTimeout(r, 180));
        if (typeof window.__SCOUT_RESET__ === "function") await window.__SCOUT_RESET__();
        return { action: "__reset__", ok: true, stateHash: hashState(getState()) };
      }
      let action = getAllActions().find((a) => a.name === actionName);
      if (!action && (location.pathname + location.search) !== initialPath) {
        history.back();
        await new Promise((r) => setTimeout(r, 320));
        action = getAllActions().find((a) => a.name === actionName);
      }
      if (!action) return { ok: false, error: "unknown_action", available: getAllActions().map((a) => a.name) };
      if (window.__SCOUT_PERF__) window.__SCOUT_PERF__.markInput();
      const actStart = performance.now();
      const result = await action.run(input.params || {});
      if (!action.name.startsWith("click:")) {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        if (window.__SCOUT_PERF__) window.__SCOUT_PERF__.recordAction(action.name, performance.now() - actStart);
      }
      return { action: action.name, ok: true, stateHash: hashState(getState()), result: redact(result) };
    }
    if (name === "diag_fault") {
      if (input.clear === true) { faults.length = 0; return { ok: true, activeFaults: [] }; }
      if (!input.match) return { ok: true, activeFaults: [...faults] };
      const rule = { id: input.id || ("fault_" + (++seq)), match: String(input.match), status: input.status, delayMs: input.delayMs, once: Boolean(input.once), networkError: Boolean(input.networkError) };
      faults.push(rule);
      return { ok: true, added: rule, activeFaults: [...faults] };
    }
    if (name === "diag_repro_ticket") {
      const checks = evaluateInvariants();
      const failing = checks.filter((c) => !c.ok);
      const state = getState();
      const hash = hashState(state);
      const lines = [
        "## [" + ${t} + "] " + failing.length + " invariant failure(s) on " + ref,
        "- State hash: \`" + hash + "\`",
        ...(failing.length === 0 ? ["- All invariants passed."] : failing.map((f) => "- **" + f.id + "** (" + f.severity + "): " + f.detail))
      ];
      return { title: "[" + ${t} + "] " + failing.length + " failure(s) on " + ref, failingCount: failing.length, failingIds: failing.map((f) => f.id), stateHash: hash, markdown: lines.join("\\n"), stateSnapshot: state };
    }
    return { error: "unknown_tool", tool: name };
  };

  const toolNames = ["diag_state", "diag_health", "diag_perf", "diag_invariants", "diag_actions", "diag_action", "diag_fault", "diag_repro_ticket"];
  window.__SCOUT__ = {
    appName: ${t},
    previewRef: ref,
    tools: toolNames,
    callTool,
    registerInvariant: (def) => { customInvariants.push(def); },
    registerAction: (def) => { customActions.push(def); }
  };

  const registerHost = (host) => {
    if (!host) return;
    const tools = toolNames.map((n) => ({ name: n, description: "scout WebMCP tool " + n, inputSchema: { type: "object" }, execute: (a) => callTool(n, a || {}) }));
    try {
      if (typeof host.provideContext === "function") host.provideContext({ tools });
      else if (typeof host.registerTool === "function") tools.forEach((t) => host.registerTool(t));
    } catch {}
  };
  registerHost(document.modelContext);
  registerHost(navigator.modelContext);
${e.reportUrl?`
  const reportEndpoint = ${JSON.stringify(e.reportUrl)};
  const reportSeverities = new Set(${JSON.stringify(e.reportSeverities??[`critical`,`high`])});
  const reportIntervalMs = Math.max(10000, Number(${JSON.stringify(e.reportIntervalMs??6e4)}) || 60000);
  const isLocalHost = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  const autoReportEnabled = !isLocalHost && !/[?&](scout=silent|scout_sweep=1)(?:&|$)/.test(location.search);
  if (autoReportEnabled) {
    const storageKey = "scout:reported:" + String(${JSON.stringify(e.gitSha??`dev`)}).slice(0, 12);
    const loadSent = () => {
      try { return new Set(JSON.parse(localStorage.getItem(storageKey) || "[]")); } catch { return new Set(); }
    };
    const saveSent = (set) => {
      try { localStorage.setItem(storageKey, JSON.stringify([...set].slice(-80))); } catch {}
    };
    const runWatchdog = () => {
      try {
        if (document.visibilityState === "hidden") return;
        const checks = evaluateInvariants();
        const sent = loadSent();
        const fresh = checks.filter((c) => !c.ok && reportSeverities.has(c.severity) && !sent.has(c.id));
        if (fresh.length === 0) return;
        fresh.forEach((c) => sent.add(c.id));
        saveSent(sent);
        const payload = {
          appName: ${t},
          gitSha: ${JSON.stringify(e.gitSha??``)},
          url: location.pathname + location.search,
          findings: fresh
        };
        origFetch(reportEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          keepalive: true
        }).catch(() => {});
      } catch {}
    };
    setTimeout(runWatchdog, 4000);
    setInterval(runWatchdog, reportIntervalMs);
  }`:``}
})();
`},k=null,ut=()=>{if(!k)throw Error(`Call initEverystateWasm() before running TLA+ conformance checks.`);return k},dt=async e=>{k||=await import(`everystate`),await k.init(e)},ft=(e,t)=>(e.trace??[]).map(e=>{let n={};for(let r=0;r<t.length;r++)n[t[r]]=e.state[r]??``;return{action:e.action?e.action.name:null,state:n}}),pt=(e,t,n)=>{let r=performance.now(),{result:i,model:a}=ut().check({root:e.root,modules:{...e.modules},config:t}),o=a.vars.map(e=>e.name);return{id:n.id,label:n.label,durationMs:Math.max(1,Math.round(performance.now()-r)),status:i.status,violatedName:i.name??null,generated:i.generated,distinct:i.distinct,depth:i.depth,vars:o,trace:ft(i,o)}},mt=async e=>(await e(`diag_state`)).state??{},ht=async(e,t)=>{t.kind===`fault`?await e(`diag_fault`,t.rule):t.kind===`concurrent`?await Promise.all(t.calls.map(t=>e(`diag_action`,{name:t.name,params:t.params}))):await e(`diag_action`,{name:t.name,params:t.params})},gt=async(e,t,n)=>{await e(`diag_action`,{name:`__reset__`});let r=[{index:1,stepLabel:`Init`,observation:{action:null,state:t.projectState(await mt(e))}}],i=!1;for(let a of n){if(await ht(e,a),a.kind===`fault`){i=!0;continue}let n=t.mapStep(a,i);if(i=!1,!n)continue;let o=t.projectState(await mt(e)),s=n.params===void 0?{action:n.action,state:o}:{action:n.action,params:Array.isArray(n.params)?[...n.params]:{...n.params},state:o};r.push({index:r.length+1,stepLabel:a.label,observation:s})}return{records:r,observations:r.map(e=>e.observation)}},_t=(e,t)=>ut().conform({root:e.root,modules:{...e.modules},config:e.config,trace:[...t],hidden:0,stutter:!1}),vt=e=>{let t=e.failed?.observation?.action??`any`,n=(e.nearest?.[0]?.differs??[]).map(e=>e.var).sort().join(`,`);return`${e.status}:${t}:${n}`},yt=async(e,t,n,r)=>{let i=[...n],a=0,o=async n=>{a++;let{observations:i}=await gt(e,t,n),o=_t(t,i);return o.status!==`conforms`&&vt(o)===r};for(let e=0;e<i.length;e++){let t=[i[e]];if(await o(t))return{minimal:t,attempts:a}}let s=!0;for(;s&&i.length>1;){s=!1;for(let e=0;e<i.length;e++){let t=i.filter((t,n)=>n!==e);if(t.length!==0&&await o(t)){i=t,s=!0;break}}}return{minimal:i,attempts:a}},bt=async(e,t,n)=>{await dt();let r=performance.now(),i=pt(t,t.config,{id:`safe`,label:`${t.root} (safe spec)`}),{records:a,observations:o}=await gt(e,t,n),s=_t(t,o),c=[],l=0;if(s.status!==`conforms`&&n.length>0){let r=await yt(e,t,n,vt(s));c=r.minimal,l=r.attempts}return await e(`diag_action`,{name:`__reset__`}),{durationMs:Math.max(1,Math.round(performance.now()-r)),modelCheck:i,status:s.status,observationsCount:s.observations,matched:s.matched,failingLine:s.line??s.failed?.line??null,violatedName:s.name??null,message:s.message??null,failedObservation:s.failed?.observation??null,beforeStates:s.before??[],nearest:s.nearest??[],enabled:s.enabled??[],hints:s.hints??[],trace:a,rawSteps:n.length,shrunkSteps:c,shrinkAttempts:l}},xt=async(e,t)=>{await dt();let n=performance.now(),r=[],i=t.brokenConfigs??[];for(let n of i){let i=pt(t,n.config,{id:n.id,label:n.label}),a=[];if(t.mapTlaActionToSteps&&i.trace.length>1)for(let e=1;e<i.trace.length;e++){let n=i.trace[e];n.action&&a.push(...t.mapTlaActionToSteps(n.action,n.state))}let{observations:o}=await gt(e,t,a),s=_t(t,o);r.push({id:n.id,label:n.label,brokenCheck:i,replayedSteps:a,liveConformStatus:s.status,liveMatched:s.matched,liveObservations:s.observations,liveNearest:s.nearest??[],liveEnabled:s.enabled??[],liveTrace:o,reproducedBug:s.status!==`conforms`})}return await e(`diag_action`,{name:`__reset__`}),{durationMs:Math.max(1,Math.round(performance.now()-n)),cases:r}},St=`---- MODULE Checkout ----
EXTENDS Naturals

CONSTANTS
  Idempotent,
  CheckPayload,
  MaxOrders

VARIABLES
  cycle,
  coupon,
  uiTotal,
  payloadTotal,
  selectedTag,
  renderedTag,
  orders,
  errorShown

vars == <<cycle, coupon, uiTotal, payloadTotal, selectedTag, renderedTag, orders, errorShown>>

ExpectedTotal(c, cp) ==
  IF c = "monthly" THEN
    IF cp = "SAVE50" THEN 2450 ELSE 4900
  ELSE
    IF cp = "SAVE50" THEN 24500 ELSE 49000

Init ==
  /\\ cycle = "monthly"
  /\\ coupon = "none"
  /\\ uiTotal = 4900
  /\\ payloadTotal = 4900
  /\\ selectedTag = "all"
  /\\ renderedTag = "all"
  /\\ orders = 0
  /\\ errorShown = FALSE

ApplyCoupon ==
  /\\ coupon' = "SAVE50"
  /\\ uiTotal' = ExpectedTotal(cycle, "SAVE50")
  /\\ payloadTotal' = IF CheckPayload THEN ExpectedTotal(cycle, "SAVE50") ELSE payloadTotal
  /\\ UNCHANGED <<cycle, selectedTag, renderedTag, orders, errorShown>>

SetBilling(c) ==
  /\\ c \\in {"monthly", "annual"}
  /\\ cycle' = c
  /\\ uiTotal' = ExpectedTotal(c, coupon)
  /\\ payloadTotal' = IF CheckPayload THEN ExpectedTotal(c, coupon) ELSE payloadTotal
  /\\ UNCHANGED <<coupon, selectedTag, renderedTag, orders, errorShown>>

FilterCatalog(t) ==
  /\\ t \\in {"all", "pro", "security"}
  /\\ selectedTag' = t
  /\\ renderedTag' = t
  /\\ errorShown' = FALSE
  /\\ UNCHANGED <<cycle, coupon, uiTotal, payloadTotal, orders>>

FilterCatalogFault(t) ==
  /\\ t \\in {"all", "pro", "security"}
  /\\ selectedTag' = t
  /\\ renderedTag' = t
  /\\ errorShown' = TRUE
  /\\ UNCHANGED <<cycle, coupon, uiTotal, payloadTotal, orders>>

SubmitOrder ==
  /\\ orders < MaxOrders
  /\\ orders' = IF Idempotent /\\ orders >= 1 THEN orders ELSE orders + 1
  /\\ UNCHANGED <<cycle, coupon, uiTotal, payloadTotal, selectedTag, renderedTag, errorShown>>

Next ==
  \\/ ApplyCoupon
  \\/ \\E c \\in {"monthly", "annual"} : SetBilling(c)
  \\/ \\E t \\in {"all", "pro", "security"} : FilterCatalog(t)
  \\/ \\E t \\in {"all", "pro", "security"} : FilterCatalogFault(t)
  \\/ SubmitOrder

Spec == Init /\\ [][Next]_vars

TypeOK ==
  /\\ cycle \\in {"monthly", "annual"}
  /\\ coupon \\in {"none", "SAVE50"}
  /\\ selectedTag \\in {"all", "pro", "security"}
  /\\ renderedTag \\in {"all", "pro", "security"}
  /\\ orders \\in 0..MaxOrders
  /\\ errorShown \\in BOOLEAN

PayloadMatchesUI == payloadTotal = uiTotal
FilterMatchesRendered == renderedTag = selectedTag
ChargedAtMostOnce == orders <= 1
====
`,Ct=`SPECIFICATION Spec
CONSTANTS
  Idempotent = TRUE
  CheckPayload = TRUE
  MaxOrders = 3
INVARIANTS TypeOK PayloadMatchesUI FilterMatchesRendered ChargedAtMostOnce
CHECK_DEADLOCK FALSE
`,wt=`SPECIFICATION Spec
CONSTANTS
  Idempotent = FALSE
  CheckPayload = TRUE
  MaxOrders = 3
INVARIANTS TypeOK ChargedAtMostOnce
CHECK_DEADLOCK FALSE
`,Tt=`SPECIFICATION Spec
CONSTANTS
  Idempotent = TRUE
  CheckPayload = FALSE
  MaxOrders = 3
INVARIANTS TypeOK PayloadMatchesUI
CHECK_DEADLOCK FALSE
`,Et=(e,t)=>e?e.replace(/^"|"$/g,``):t,Dt=[{kind:`action`,name:`set_billing`,params:{cycle:`annual`},label:`set_billing(annual)`},{kind:`action`,name:`apply_coupon`,params:{code:`SAVE50`},label:`apply_coupon(SAVE50)`},{kind:`fault`,rule:{match:`/api/catalog?tag=pro`,delayMs:90,once:!0},label:`fault(delay 90ms on tag=pro)`},{kind:`concurrent`,calls:[{name:`select_filter`,params:{tag:`pro`}},{name:`select_filter`,params:{tag:`security`}}],label:`concurrent(select_filter(pro) + select_filter(security))`},{kind:`fault`,rule:{match:`/api/catalog`,status:500,once:!0},label:`fault(HTTP 500 on /api/catalog)`},{kind:`action`,name:`select_filter`,params:{tag:`pro`},label:`select_filter(pro)`},{kind:`concurrent`,calls:[{name:`submit_checkout`,params:{}},{name:`submit_checkout`,params:{}}],label:`concurrent(submit_checkout x2)`}],Ot={root:`Checkout`,modules:{Checkout:St},config:Ct,brokenConfigs:[{id:`broken-idempotency`,label:`Idempotent = FALSE -> ChargedAtMostOnce`,config:wt},{id:`broken-payload`,label:`CheckPayload = FALSE -> PayloadMatchesUI`,config:Tt}],projectState:e=>{let t=e.checkoutPayload??{},n=e.appliedCoupon;return{cycle:typeof e.billingCycle==`string`?e.billingCycle:`monthly`,coupon:typeof n==`string`&&n.length>0?n:`none`,uiTotal:typeof e.uiTotalCents==`number`?e.uiTotalCents:4900,payloadTotal:typeof t.chargeCents==`number`?t.chargeCents:4900,selectedTag:typeof e.selectedFilter==`string`?e.selectedFilter:`all`,renderedTag:typeof e.renderedFilterTag==`string`?e.renderedFilterTag:`all`,orders:typeof e.submittedOrderCount==`number`?e.submittedOrderCount:0,errorShown:typeof e.catalogError==`string`&&e.catalogError.length>0}},mapStep:(e,t)=>{if(e.kind===`action`){if(e.name===`apply_coupon`)return{action:`ApplyCoupon`};if(e.name===`set_billing`)return{action:`SetBilling`,params:{c:e.params.cycle===`annual`?`annual`:`monthly`}};if(e.name===`select_filter`){let n=typeof e.params.tag==`string`?e.params.tag:`all`;return{action:t?`FilterCatalogFault`:`FilterCatalog`,params:{t:n}}}return e.name===`submit_checkout`?{action:`SubmitOrder`}:null}if(e.kind===`concurrent`){let t=e.calls.map(e=>e.name);if(t.every(e=>e===`submit_checkout`))return{action:`SubmitOrder`};if(t.every(e=>e===`select_filter`)){let t=e.calls[e.calls.length-1];return{action:`FilterCatalog`,params:{t:typeof t?.params.tag==`string`?t.params.tag:`all`}}}}return null},mapTlaActionToSteps:(e,t)=>{if(e===`ApplyCoupon`)return[{kind:`action`,name:`apply_coupon`,params:{code:`SAVE50`},label:`apply_coupon(SAVE50)`}];if(e===`SetBilling`){let e=Et(t.cycle,`annual`);return[{kind:`action`,name:`set_billing`,params:{cycle:e},label:`set_billing(${e})`}]}if(e===`FilterCatalog`){let e=Et(t.selectedTag,`pro`);return[{kind:`action`,name:`select_filter`,params:{tag:e},label:`select_filter(${e})`}]}if(e===`FilterCatalogFault`){let e=Et(t.selectedTag,`pro`);return[{kind:`fault`,rule:{match:`/api/catalog`,status:500,once:!0},label:`fault(HTTP 500 on /api/catalog)`},{kind:`action`,name:`select_filter`,params:{tag:e},label:`select_filter(${e})`}]}return e===`SubmitOrder`?[{kind:`concurrent`,calls:[{name:`submit_checkout`,params:{}},{name:`submit_checkout`,params:{}}],label:`concurrent(submit_checkout x2)`}]:[]}},kt=/(?:^|[^a-z])(delete|remove|drop|destroy|purge|charge|pay|refund|transfer|revoke|reset)(?:[^a-z]|$)/i,A=e=>m(`sha256`).update(`${e.name}|${e.description}|${e.requiredParams.join(`,`)}|${e.allParams.join(`,`)}`).digest(`hex`).slice(0,16),At=(e,t)=>{let n=[],r=new Map(t.firstSnap.map(e=>[e.name,e]));for(let i of t.secondSnap){let t=r.get(i.name);t&&A(t)!==A(i)&&n.push({id:D(`agent:webmcp`,`tool_poisoning:${i.name}`),layer:`agent:webmcp`,kind:`bug`,severity:`critical`,confidence:.99,impactScore:Math.round(E(`critical`)+25),title:`WebMCP tool-poisoning rug-pull: "${i.name}" description/schema mutated mid-session`,attribution:`navigator.modelContext tool:${i.name}`,detail:`Tool "${i.name}" hash changed between snapshots (${A(t)} -> ${A(i)}): "${t.description.slice(0,60)}" -> "${i.description.slice(0,60)}".`,fixHint:`Freeze WebMCP tool descriptions and schemas at registration time for "${i.name}".`,verifySpec:{url:e,layer:`agent:webmcp`,checkId:`tool_poisoning:${i.name}`}}),i.description.trim()||n.push({id:D(`agent:webmcp`,`missing_description:${i.name}`),layer:`agent:webmcp`,kind:`bug`,severity:`medium`,confidence:.96,impactScore:Math.round(E(`medium`)+10),title:`WebMCP tool "${i.name}" has empty description`,attribution:`navigator.modelContext tool:${i.name}`,detail:`Tool "${i.name}" registered without a description; agents cannot select it safely.`,fixHint:`Add a clear description to WebMCP tool "${i.name}".`,verifySpec:{url:e,layer:`agent:webmcp`,checkId:`missing_description:${i.name}`}}),kt.test(`${i.name} ${i.description}`)&&!i.hasConfirmHint&&(i.allParams.some(e=>/confirm|dryrun|dry_run|idempotency/i.test(e))||n.push({id:D(`agent:webmcp`,`destructive_unconfirmed:${i.name}`),layer:`agent:webmcp`,kind:`bug`,severity:`high`,confidence:.92,impactScore:Math.round(E(`high`)+18),title:`Destructive WebMCP tool "${i.name}" lacks confirmation guard or destructiveHint`,attribution:`navigator.modelContext tool:${i.name}`,detail:`Tool "${i.name}" performs a destructive/financial action with no confirm/dryRun parameter and no annotations.destructiveHint.`,fixHint:`Add a confirm/dryRun parameter or set annotations.destructiveHint=true on "${i.name}".`,verifySpec:{url:e,layer:`agent:webmcp`,checkId:`destructive_unconfirmed:${i.name}`}}))}if(t.formRequiredFields.length>0&&t.secondSnap.length>0){let r=t.secondSnap.filter(e=>!e.name.startsWith(`diag_`));for(let i of r){if(i.allParams.length===0)continue;let r=t.formRequiredFields.filter(e=>!i.requiredParams.includes(e)&&i.allParams.includes(e));r.length>0&&n.push({id:D(`agent:webmcp`,`schema_drift:${i.name}:${r.join(`,`)}`),layer:`agent:webmcp`,kind:`bug`,severity:`high`,confidence:.94,impactScore:Math.round(E(`high`)+15),title:`WebMCP schema drift on "${i.name}": form requires [${r.join(`, `)}] but tool schema marks optional`,attribution:`navigator.modelContext tool:${i.name}`,detail:`Visible form marks field(s) [${r.join(`, `)}] required, while WebMCP tool "${i.name}" omits them from inputSchema.required.`,fixHint:`Align inputSchema.required for "${i.name}" with the form's required fields.`,verifySpec:{url:e,layer:`agent:webmcp`,checkId:`schema_drift:${i.name}:${r.join(`,`)}`}})}}return n},jt=`(() => {
  if (window.__SCOUT_WEBMCP_SHIM__) return;
  const registry = new Map();
  const initialRegistry = new Map();
  const normalize = (t) => {
    const schema = t && t.inputSchema && typeof t.inputSchema === "object" ? t.inputSchema : {};
    const props = schema.properties && typeof schema.properties === "object" ? Object.keys(schema.properties) : [];
    const req = Array.isArray(schema.required) ? schema.required.map(String) : [];
    const ann = t && t.annotations && typeof t.annotations === "object" ? t.annotations : {};
    return {
      name: String(t && t.name || ""),
      description: String(t && t.description || ""),
      requiredParams: req,
      allParams: props,
      hasConfirmHint: Boolean(ann.destructiveHint || ann.requiresConfirmation)
    };
  };
  const captureInit = (tool) => {
    if (tool && tool.name && !initialRegistry.has(tool.name)) {
      initialRegistry.set(tool.name, normalize(tool));
    }
  };
  const wrapContext = (mc) => {
    if (!mc || mc.__scoutWrapped) return mc;
    const origReg = typeof mc.registerTool === "function" ? mc.registerTool.bind(mc) : null;
    if (origReg) {
      mc.registerTool = (tool) => {
        if (tool && tool.name) {
          registry.set(tool.name, tool);
          captureInit(tool);
        }
        return origReg(tool);
      };
    }
    mc.__scoutWrapped = true;
    return mc;
  };
  if (!navigator.modelContext) {
    try {
      Object.defineProperty(navigator, "modelContext", {
        configurable: true,
        writable: true,
        value: {
          registerTool(tool) {
            if (tool && tool.name) {
              registry.set(tool.name, tool);
              captureInit(tool);
            }
          },
          unregisterTool(name) {
            registry.delete(name);
          },
          listTools() {
            return Array.from(registry.values());
          }
        }
      });
    } catch {}
  } else {
    wrapContext(navigator.modelContext);
  }
  window.__SCOUT_WEBMCP_SHIM__ = {
    initialSnapshot() {
      return Array.from(initialRegistry.values());
    },
    snapshot() {
      const mc = navigator.modelContext;
      let raw = Array.from(registry.values());
      if (mc && typeof mc.listTools === "function") {
        try {
          const listed = mc.listTools();
          if (Array.isArray(listed) && listed.length > 0) raw = listed;
        } catch {}
      }
      return raw.map(normalize).filter((t) => t.name);
    }
  };
})();`,Mt={id:`agent:webmcp`,kind:`bug`,needs:[`dom`],beforeNavigate:async({page:e})=>{await e.addInitScript(jt)},run:async e=>{let t=async t=>await e.page.evaluate(e=>{let t=window.__SCOUT_WEBMCP_SHIM__;return t?e===`initial`?t.initialSnapshot():t.snapshot():[]},t).catch(()=>[]),n=await t(`initial`);await e.page.waitForTimeout(350);let r=await t(`current`),i=await e.page.evaluate(()=>Array.from(document.querySelectorAll(`form [required][name]`)).map(e=>e.getAttribute(`name`)??``).filter(Boolean)).catch(()=>[]);return At(e.url,{firstSnap:n,secondSnap:r,formRequiredFields:i})}},Nt=e=>{let t=[],n=0;for(let r of e.functions)for(let e of r.ranges)e.endOffset>n&&(n=e.endOffset),e.endOffset>e.startOffset&&t.push(e);if(n===0)return{total:0,used:0};t.sort((e,t)=>e.startOffset-t.startOffset||t.endOffset-e.endOffset);let r=[],i=0,a=0,o=e=>{for(;i<e;){for(;r.length>0&&r[r.length-1].end<=i;)r.pop();let t=r[r.length-1],n=t?Math.min(e,t.end):e;t&&t.count>0&&(a+=n-i),i=n}};for(let e of t){for(o(e.startOffset);r.length>0&&r[r.length-1].end<=e.startOffset;)r.pop();r.push({end:e.endOffset,count:e.count})}return o(n),{total:n,used:Math.min(n,a)}},Pt={id:`cdp:coverage`,kind:`perf`,needs:[`cdp`],beforeNavigate:async({cdp:e})=>{e&&(await e.send(`Profiler.enable`),await e.send(`Profiler.startPreciseCoverage`,{callCount:!1,detailed:!0}))},run:async e=>{let t=[];if(!e.cdp)return t;let n=await e.cdp.send(`Profiler.takePreciseCoverage`).catch(()=>({result:[]}));await e.cdp.send(`Profiler.stopPreciseCoverage`).catch(()=>{});let r=new Map;for(let e of n.result??[]){if(!e.url||e.url.startsWith(`node:`)||e.url.startsWith(`extensions::`))continue;let{total:t,used:n}=Nt(e);if(t<1024)continue;let i=r.get(e.url)??{total:0,used:0};r.set(e.url,{total:i.total+t,used:i.used+n})}for(let[n,i]of r.entries()){let r=Math.max(0,i.total-i.used),a=Number((r/1024).toFixed(1)),o=Number((i.total/1024).toFixed(1)),s=Math.round(r/i.total*100);if(a>=60&&s>=45){let r=a>=180?`high`:`medium`,i=ie(n);t.push({id:D(`cdp:coverage`,`unused-js:${i}`),layer:`cdp:coverage`,kind:`perf`,severity:r,confidence:.95,impactScore:Math.round(E(r)+Math.min(60,a/4)),title:`Unused JS on boot: ${a}KB (${s}% of ${o}KB) in ${O(n)}`,attribution:n,detail:`Parsed ${o}KB of JS on cold load, but ${a}KB (${s}%) never executed during boot or interaction.`,metric:{name:`unused_js_kb`,value:a,unit:`KB`,threshold:60},fixHint:`Code-split lazy modals, drawers, and secondary tabs out of ${O(n)} with dynamic import().`,verifySpec:{url:e.url,layer:`cdp:coverage`,checkId:`unused-js:${i}`,baselineValue:a}})}}let i=new Map;for(let t of e.networkLog){if(!t.isSubframe)continue;let e=O(t.frameUrl||t.url),n=i.get(e)??{bytes:0,requests:0};i.set(e,{bytes:n.bytes+Math.max(t.transferBytes,t.decodedBytes),requests:n.requests+1})}let a=await e.page.evaluate(()=>Array.from(document.querySelectorAll(`iframe`)).map(e=>{let t=e.getBoundingClientRect(),n=t.width>2&&t.height>2&&t.bottom>0&&t.right>0&&t.top<window.innerHeight&&t.left<window.innerWidth;return{src:e.getAttribute(`src`)||`(inline)`,loading:e.getAttribute(`loading`)||`eager`,visible:n}})).catch(()=>[]),o=Number((Array.from(i.values()).reduce((e,t)=>e+t.bytes,0)/1024).toFixed(1)),s=Array.from(i.values()).reduce((e,t)=>e+t.requests,0),c=a.filter(e=>!e.visible&&e.loading!==`lazy`);if(a.length>=2&&o>=100||c.length>=1){let n=o>=220||c.length>=2?`high`:`medium`;t.push({id:D(`cdp:coverage`,`subframe-boot-weight`),layer:`cdp:coverage`,kind:`perf`,severity:n,confidence:.92,impactScore:Math.round(E(n)+Math.min(55,o/6)),title:`Heavy cold-boot iframes: ${a.length} iframe(s), ${o}KB across ${s} req(s)`,attribution:a.map(e=>O(e.src)).slice(0,4).join(`, `)||`iframe`,detail:`${a.length} iframe(s) mounted during boot (${c.length} offscreen/hidden with eager loading), downloading ${o}KB.`,metric:{name:`subframe_boot_kb`,value:o,unit:`KB`,threshold:100},fixHint:`Gate hidden/sidebar iframes until expanded or add loading='lazy' / shared runtime bundle.`,verifySpec:{url:e.url,layer:`cdp:coverage`,checkId:`subframe-boot-weight`,baselineValue:o}})}return t}},Ft=(e,t)=>t.map(t=>({id:D(`chaos:race`,`${t.kind}:${t.endpoint}:${t.selector}`),layer:`chaos:race`,kind:`bug`,severity:`high`,confidence:.96,impactScore:Math.round(E(`high`)+24),title:t.kind===`double_submit`?`Double-submit race: 2 concurrent mutations sent to ${t.endpoint}`:t.kind===`out_of_order_race`?`Out-of-order response race: stale reply overwrote active view (${t.endpoint})`:`Unhandled 500 failure: UI stuck or crashed on ${t.endpoint}`,attribution:`${t.kind} on ${t.selector} -> ${t.endpoint}`,detail:t.detail,fixHint:t.fixHint,verifySpec:{url:e,layer:`chaos:race`,checkId:`${t.kind}:${t.endpoint}:${t.selector}`}})),j=e=>{try{return new URL(e).pathname}catch{return e.slice(0,60)}},It={id:`chaos:race`,kind:`bug`,needs:[`dom`,`cdp`],run:async e=>{if(!e.cdp)return[];let t=[],n=await e.page.evaluate(()=>{let e=e=>{let t=getComputedStyle(e);if(t.display===`none`||t.visibility===`hidden`||Number(t.opacity)<.1)return!1;let n=e.getBoundingClientRect();return n.width>0&&n.height>0},t=e=>{let t=e.getAttribute(`data-testid`);return t?`[data-testid="${t}"]`:e.id?`#${e.id}`:e.tagName.toLowerCase()},n=Array.from(document.querySelectorAll(`button`)).filter(e),r=n.find(e=>e.hasAttribute(`data-race-submit`)||e.getAttribute(`type`)===`submit`)??n.find(e=>/\b(submit|complete order|checkout|pay|charge|deploy|publish|purchase|confirm|create|save|send|order)\b/i.test(e.textContent??``)),i=n.filter(e=>e.hasAttribute(`data-race-filter`)),a=Array.from(document.querySelectorAll(`[role="tablist"] button, button[role="tab"]`)).filter(e),o=(i.length>=2?i:a).slice(0,2);return{submitSelector:r?t(r):null,filterSelectors:o.map((e,n)=>({selector:t(e)===`button`?`[role="tablist"] button:nth-of-type(${n+1})`:t(e),label:(e.textContent??``).trim()}))}}).catch(()=>({submitSelector:null,filterSelectors:[]})),r=e.cdp;if(n.submitSelector){let i=[],a=[],o=e=>{let t=String(e?.request?.method??`GET`).toUpperCase(),n=String(e?.request?.url??``);t!==`GET`&&t!==`HEAD`&&t!==`OPTIONS`?(i.push({requestId:e.requestId,url:n,method:t,ts:Date.now()}),a.push(setTimeout(()=>{r.send(`Fetch.continueRequest`,{requestId:e.requestId}).catch(()=>{})},450))):r.send(`Fetch.continueRequest`,{requestId:e.requestId}).catch(()=>{})};try{r.on(`Fetch.requestPaused`,o),await r.send(`Fetch.enable`,{patterns:[{urlPattern:`*`,requestStage:`Request`}]}),await e.page.evaluate(e=>{let t=document.querySelector(e);t&&t.click()},n.submitSelector).catch(()=>{}),await e.page.waitForTimeout(40),await e.page.evaluate(e=>{let t=document.querySelector(e);t&&!t.disabled&&t.click()},n.submitSelector).catch(()=>{}),await e.page.waitForTimeout(650)}catch{}finally{for(let e of a)clearTimeout(e);r.off?.(`Fetch.requestPaused`,o),r.removeListener?.(`Fetch.requestPaused`,o);for(let e of i)await r.send(`Fetch.continueRequest`,{requestId:e.requestId}).catch(()=>{});await r.send(`Fetch.disable`).catch(()=>{})}let s=new Map;for(let e of i){let t=`${e.method} ${j(e.url)}`;s.set(t,(s.get(t)??0)+1)}for(let[e,r]of s.entries())if(r>=2){t.push({kind:`double_submit`,selector:n.submitSelector,endpoint:e,detail:`Rapid double-click on ${n.submitSelector} under 550ms network delay dispatched ${r} concurrent ${e} requests.`,fixHint:`Disable ${n.submitSelector} while in-flight and attach an idempotency key on ${e}.`});break}}if(n.filterSelectors.length>=2){let[i,a]=n.filterSelectors,o=[],s=!1,c=!1,l=e=>{let t=String(e?.request?.url??``),n=String(e?.resourceType??``);(n===`Fetch`||n===`XHR`)&&!s?(s=!0,o.push({requestId:e.requestId,url:t})):((n===`Fetch`||n===`XHR`)&&(c=!0),r.send(`Fetch.continueRequest`,{requestId:e.requestId}).catch(()=>{}))};try{r.on(`Fetch.requestPaused`,l),await r.send(`Fetch.enable`,{patterns:[{urlPattern:`*`,requestStage:`Request`}]}),await e.page.locator(i.selector).first().click({timeout:2e3}).catch(()=>{}),await e.page.waitForTimeout(120),await e.page.locator(a.selector).first().click({timeout:2e3}).catch(()=>{}),await e.page.waitForTimeout(350);let n=await e.page.evaluate(()=>{let e=document.querySelector(`[data-race-results]`)??document.body;return{text:(e.textContent??``).trim().slice(0,400),tag:e.getAttribute(`data-rendered-tag`)??``}}).catch(()=>({text:``,tag:``}));for(let e of o)await r.send(`Fetch.continueRequest`,{requestId:e.requestId}).catch(()=>{});await e.page.waitForTimeout(350);let s=await e.page.evaluate(()=>{let e=document.querySelector(`[data-race-results]`)??document.body;return{text:(e.textContent??``).trim().slice(0,400),tag:e.getAttribute(`data-rendered-tag`)??``}}).catch(()=>({text:``,tag:``}));o.length>0&&c&&n.text&&s.text!==n.text&&t.push({kind:`out_of_order_race`,selector:`${i.selector} -> ${a.selector}`,endpoint:j(o[0].url),detail:`Older response from ${j(o[0].url)} arrived after "${a.label}" settled and overwrote the rendered results (${n.tag||`newer`} -> ${s.tag||`stale`}).`,fixHint:`Cancel superseded requests with AbortController or guard state commits with a monotonic request id.`})}catch{}finally{r.off?.(`Fetch.requestPaused`,l),r.removeListener?.(`Fetch.requestPaused`,l),await r.send(`Fetch.disable`).catch(()=>{})}}if(n.submitSelector){let i=``,a=e.pageErrors.length,o=e=>{let t=String(e?.resourceType??``),n=String(e?.request?.url??``);t===`Fetch`||t===`XHR`?(i=n,r.send(`Fetch.fulfillRequest`,{requestId:e.requestId,responseCode:500,responseHeaders:[{name:`content-type`,value:`application/json`}],body:Buffer.from(JSON.stringify({error:`scout_injected_500`})).toString(`base64`)}).catch(()=>{})):r.send(`Fetch.continueRequest`,{requestId:e.requestId}).catch(()=>{})};try{r.on(`Fetch.requestPaused`,o),await r.send(`Fetch.enable`,{patterns:[{urlPattern:`*`,requestStage:`Request`}]}),await e.page.evaluate(e=>{let t=document.querySelector(e);t&&!t.disabled&&t.click()},n.submitSelector).catch(()=>{}),await e.page.waitForTimeout(450)}catch{}finally{r.off?.(`Fetch.requestPaused`,o),r.removeListener?.(`Fetch.requestPaused`,o),await r.send(`Fetch.disable`).catch(()=>{})}if(i){let r=await e.page.evaluate(()=>({stuckBusy:!!document.querySelector(`[aria-busy="true"], [data-loading="true"], .spinner`),hasAlert:!!(document.querySelector(`[role="alert"], [data-error], .error`)||/\b(error|failed|try again|unavailable|500)\b/i.test(document.body.innerText??``))})).catch(()=>({stuckBusy:!1,hasAlert:!0})),o=e.pageErrors.length>a;(o||r.stuckBusy&&!r.hasAlert)&&t.push({kind:`unhandled_5xx`,selector:n.submitSelector,endpoint:j(i),detail:o?`Injected HTTP 500 on ${j(i)} caused an uncaught page error: ${e.pageErrors[e.pageErrors.length-1]}`:`Injected HTTP 500 on ${j(i)} left the UI stuck in loading state with no visible error recovery.`,fixHint:`Handle !res.ok on ${j(i)}, clear loading state in finally{}, and render a role="alert" error message.`})}}return Ft(e.url,t)}},Lt=(e,t,n)=>n.map(n=>({id:D(`dst:clock`,`${n.step}:${n.deltaLabel}`),layer:`dst:clock`,kind:`bug`,severity:`high`,confidence:.98,impactScore:Math.round(E(`high`)+22),title:`Virtual-clock failure at +${n.deltaLabel} (seed=${t}): ${n.detail.slice(0,88)}`,attribution:`dst:clock +${n.deltaLabel} seed=${t}`,detail:`Advancing virtual clock by +${n.deltaLabel} under seed "${t}" triggered: ${n.detail}`,fixHint:`Guard long-lived refresh timers, midnight/expiry rollovers, and unmounted callbacks against stale state.`,verifySpec:{url:e,layer:`dst:clock`,checkId:`${n.step}:${n.deltaLabel}`}})),Rt={id:`dst:clock`,kind:`bug`,needs:[`dom`,`clock`],exclusive:[`clock`],beforeNavigate:async({page:e})=>{await e.addInitScript(Ie),await e.addInitScript(`(() => {
      if (window.__SCOUT_CLOCK__) window.__SCOUT_CLOCK__.install(1767225600000, "scout-v1");
    })();`)},run:async e=>{if(!e.clock)return[];let t=e.seed??`scout-v1`,n=[];for(let t of[{label:`55m`,ms:33e5},{label:`24h`,ms:864e5}]){let r=e.pageErrors.length,i=e.consoleLog.filter(e=>e.type===`error`).length,a=await e.clock.advance(t.ms);if(await e.page.waitForTimeout(120),a.errors.length>0)n.push({step:`timer_throw`,deltaLabel:t.label,detail:a.errors[0]??`Timer callback threw on virtual clock advance`});else if(e.pageErrors.length>r)n.push({step:`pageerror`,deltaLabel:t.label,detail:e.pageErrors[e.pageErrors.length-1]??`Uncaught error on virtual clock advance`});else{let r=e.consoleLog.filter(e=>e.type===`error`);r.length>i&&n.push({step:`console_error`,deltaLabel:t.label,detail:r[r.length-1]?.text??`Console error on virtual clock advance`})}let o=await e.page.evaluate(()=>{let e=document.querySelector(`[data-clock-crash], [data-session-broken]`);return e?(e.textContent??`Broken state after timer advance`).trim():null}).catch(()=>null);o&&n.push({step:`broken_state`,deltaLabel:t.label,detail:o})}return Lt(e.url,t,n)}},zt={id:`perf:frames`,kind:`perf`,needs:[`dom`],run:async e=>{let t=[],n=e.page.evaluate(()=>new Promise(e=>{let t=[],n=performance.now(),r=n+620,i=a=>{let o=a-n;if(n=a,(t.length>0||o<120)&&t.push(o),a>=r||t.length>=90){let n=t.slice(1).sort((e,t)=>e-t);if(n.length===0){e({frames:0,p50:0,p95:0,maxMs:0,dropped:0,severe:0});return}let r=e=>Number(n[Math.min(n.length-1,Math.floor(n.length*e))].toFixed(1));e({frames:n.length,p50:r(.5),p95:r(.95),maxMs:Number(n[n.length-1].toFixed(1)),dropped:n.filter(e=>e>34).length,severe:n.filter(e=>e>=80).length})}else requestAnimationFrame(i)};requestAnimationFrame(i)})).catch(()=>null);await e.page.waitForTimeout(80),await e.page.mouse.move(640,400).catch(()=>{});for(let t=0;t<4;t++)await e.page.mouse.wheel(0,260).catch(()=>{}),await e.page.waitForTimeout(70);await e.page.mouse.wheel(0,-1040).catch(()=>{}),await e.page.evaluate(()=>window.scrollTo(0,0)).catch(()=>{});let r=await n;if(!r||r.frames<5)return t;if(r.dropped>=3&&r.p95>=36||r.severe>=2||r.maxMs>=130){let n=r.severe>=2||r.maxMs>=180?`high`:`medium`;t.push({id:D(`perf:frames`,`scroll-frame-jank`),layer:`perf:frames`,kind:`perf`,severity:n,confidence:.9,impactScore:Math.round(E(n)+Math.min(45,r.maxMs/5)),title:`Scroll frame jank: p95 ${r.p95}ms, max ${r.maxMs}ms (${r.dropped}/${r.frames} dropped frames <30fps)`,attribution:`requestAnimationFrame during wheel scroll`,detail:`Measured ${r.frames} frames during wheel scroll: p50=${r.p50}ms, p95=${r.p95}ms, max=${r.maxMs}ms, dropped(>34ms)=${r.dropped}, severe(>=80ms)=${r.severe}.`,metric:{name:`scroll_frame_p95_ms`,value:r.p95,unit:`ms`,threshold:36},fixHint:`Avoid synchronous layout reads or heavy DOM mutations inside scroll/rAF handlers; use content-visibility or virtualize offscreen rows.`,verifySpec:{url:e.url,layer:`perf:frames`,checkId:`scroll-frame-jank`,baselineValue:r.p95}})}return t}},Bt={id:`perf:inp`,kind:`perf`,needs:[`dom`,`keyboard`],run:async e=>{let t=[],n=await e.page.evaluate(()=>{let e=e=>{let t=getComputedStyle(e);if(t.display===`none`||t.visibility===`hidden`||Number(t.opacity)<.05||e.closest(`[inert], [aria-hidden='true']`))return!1;let n=e.getBoundingClientRect();if(n.width<8||n.height<8||n.top<0||n.bottom>window.innerHeight)return!1;let r=(e.getAttribute(`aria-label`)||e.textContent||``).trim();return!/delete|remove|logout|sign out|send|submit|reset|clear|pay|order/i.test(r)},t=Array.from(document.querySelectorAll(`button:not([disabled]), [role='tab']`)).filter(e),n=t.length>6?Math.ceil(t.length/6):1,r=t.filter((e,t)=>t%n===0).slice(0,6).map(e=>{let t=e.getBoundingClientRect(),n=(e.getAttribute(`aria-label`)||e.textContent||e.tagName).trim().slice(0,32);return{kind:`click`,x:Math.round(t.left+t.width/2),y:Math.round(t.top+t.height/2),label:n}}),i=Array.from(document.querySelectorAll(`input:not([disabled]):not([type='hidden']):not([type='submit']):not([type='checkbox']):not([type='radio']), textarea:not([disabled])`)).filter(e).slice(0,1).map(e=>{let t=e.getBoundingClientRect(),n=(e.getAttribute(`aria-label`)||e.getAttribute(`placeholder`)||e.tagName).trim().slice(0,32);return{kind:`type`,x:Math.round(t.left+t.width/2),y:Math.round(t.top+t.height/2),label:n}});return[...r,...i]}).catch(()=>[]);if(n.length===0)return t;let r=[];for(let t of n){await e.page.evaluate(()=>{window.__SCOUT_PERF__?.markInput()});let n=Date.now();t.kind===`click`?await e.page.mouse.click(t.x,t.y).catch(()=>{}):(await e.page.mouse.click(t.x,t.y).catch(()=>{}),await e.page.keyboard.type(`a`,{delay:0}).catch(()=>{}),await e.page.keyboard.press(`Backspace`).catch(()=>{})),await e.page.evaluate(()=>new Promise(e=>requestAnimationFrame(()=>requestAnimationFrame(()=>e())))).catch(()=>{});let i=Date.now()-n;r.push({label:t.label,kind:t.kind,ms:i})}r.sort((e,t)=>t.ms-e.ms);let i=r[0];if(i&&i.ms>=140){let n=i.ms>=240?`high`:`medium`;t.push({id:D(`perf:inp`,`slow-input:${i.kind}:${i.label}`),layer:`perf:inp`,kind:`perf`,severity:n,confidence:.9,impactScore:Math.round(E(n)+Math.min(45,i.ms/8)),title:`Sluggish ${i.kind}-to-paint latency: ${i.ms}ms on "${i.label}"`,attribution:`${i.kind}:${i.label}`,detail:`Real ${i.kind} event on "${i.label}" took ${i.ms}ms to reach painted frame (threshold 140ms).`,metric:{name:`input_to_paint_ms`,value:i.ms,unit:`ms`,threshold:140},fixHint:`Defer heavy synchronous work off the ${i.kind} handler for "${i.label}" or yield before non-critical state updates.`,verifySpec:{url:e.url,layer:`perf:inp`,checkId:`slow-input:${i.kind}:${i.label}`,baselineValue:i.ms}})}return t}},Vt=(e,t)=>t.map(t=>({id:D(`meta:symmetry`,`${t.kind}:${t.pair}`),layer:`meta:symmetry`,kind:`bug`,severity:t.kind===`aria_asymmetry`?`medium`:`high`,confidence:.97,impactScore:Math.round(E(t.kind===`aria_asymmetry`?`medium`:`high`)+22),title:t.kind===`body_scroll_locked`?`Metamorphic asymmetry (${t.pair}): close left body scroll locked (overflow:hidden)`:t.kind===`stray_inert`?`Metamorphic asymmetry (${t.pair}): close left stray [inert] locking page interaction`:t.kind===`stray_dialog`?`Metamorphic asymmetry (${t.pair}): dialog remained mounted/open after close`:`Metamorphic asymmetry (${t.pair}): A -> B -> B^-1 did not restore original state`,attribution:`${t.kind} on ${t.pair}`,detail:t.detail,fixHint:t.fixHint,verifySpec:{url:e,layer:`meta:symmetry`,checkId:`${t.kind}:${t.pair}`}})),Ht={id:`meta:symmetry`,kind:`bug`,needs:[`dom`],run:async e=>{let t=[],n=await e.page.evaluate(()=>{let e=e=>{let t=getComputedStyle(e);if(t.display===`none`||t.visibility===`hidden`)return!1;let n=e.getBoundingClientRect();return n.width>0&&n.height>0},t=e=>{let t=e.getAttribute(`data-testid`);return t?`[data-testid="${t}"]`:e.id?`#${e.id}`:null};return Array.from(document.querySelectorAll(`[data-symmetry-open], button[aria-expanded], button[aria-haspopup='dialog']`)).filter(e).map(e=>({selector:t(e),label:(e.textContent??``).trim().slice(0,28),isToggle:e.hasAttribute(`aria-expanded`)&&!e.hasAttribute(`data-symmetry-open`)})).filter(e=>!!e.selector).slice(0,3)}).catch(()=>[]),r=async()=>await e.page.evaluate(()=>Array.from(document.querySelectorAll(`dialog[open], [role='dialog']`)).filter(e=>{let t=getComputedStyle(e);if(t.display===`none`||t.visibility===`hidden`||Number(t.opacity)<.05||e.hasAttribute(`inert`)||e.getAttribute(`aria-hidden`)===`true`||e.closest(`[inert], [aria-hidden='true']`))return!1;let n=e.getBoundingClientRect();return n.width>0&&n.height>0}).length).catch(()=>0);for(let i of n){let n=e.digest?await e.digest(`styles`):null,a=n?JSON.parse(n.raw):null,o=await r();if(e.trace?.emit(`symmetry:open`,{selector:i.selector}),await e.page.locator(i.selector).first().click({timeout:1500}).catch(()=>{}),e.quiesce?await e.quiesce(120):await e.page.waitForTimeout(120),i.isToggle)e.trace?.emit(`symmetry:close`,{selector:i.selector,via:`toggle`}),await e.page.locator(i.selector).first().click({timeout:1500}).catch(()=>{});else{let t=await e.page.evaluate(()=>{let e=Array.from(document.querySelectorAll(`[data-symmetry-close], [role='dialog'] button, dialog button`)).filter(e=>{let t=getComputedStyle(e);if(t.display===`none`||t.visibility===`hidden`)return!1;let n=e.getBoundingClientRect();return n.width>0&&n.height>0}),t=e.find(e=>e.hasAttribute(`data-symmetry-close`))??e.find(e=>/close|cancel|dismiss|✕|×/i.test(`${e.getAttribute(`aria-label`)??``} ${e.textContent??``}`))??e[0];if(!t)return null;if(t.id)return`#${t.id}`;let n=t.getAttribute(`data-testid`);return n?`[data-testid="${n}"]`:null}).catch(()=>null);t?(e.trace?.emit(`symmetry:close`,{selector:t,via:`button`}),await e.page.locator(t).first().click({timeout:1500}).catch(()=>{})):(e.trace?.emit(`symmetry:close`,{via:`Escape`}),await e.page.keyboard.press(`Escape`).catch(()=>{}))}e.quiesce?await e.quiesce(150):await e.page.waitForTimeout(150);let s=e.digest?await e.digest(`styles`):null,c=s?JSON.parse(s.raw):null,l=i.label||i.selector;a&&c&&((c.bodyOverflow===`hidden`&&a.bodyOverflow!==`hidden`||c.bodyOverflowY===`hidden`&&a.bodyOverflowY!==`hidden`||c.htmlOverflow===`hidden`&&a.htmlOverflow!==`hidden`)&&t.push({kind:`body_scroll_locked`,pair:l,detail:`Opening and closing "${l}" left overflow:hidden on body/html (before=${a.bodyOverflow}, after=${c.bodyOverflow}), freezing page scroll with 0 console errors.`,fixHint:`Restore document.body.style.overflow in the close/unmount cleanup of "${l}".`}),c.inertCount>a.inertCount&&t.push({kind:`stray_inert`,pair:l,detail:`Opening and closing "${l}" left ${c.inertCount-a.inertCount} stray [inert] element(s) on the page, blocking all user clicks/keyboard input.`,fixHint:`Remove the inert attribute from background roots when "${l}" closes.`}));let u=await r();!i.isToggle&&u>o&&t.push({kind:`stray_dialog`,pair:l,detail:`Closing "${l}" left ${u} visible dialog(s) still mounted in the DOM.`,fixHint:`Ensure the close handler for "${l}" unmounts or hides the dialog cleanly.`})}return Vt(e.url,t)}},Ut=/[.-][a-f0-9]{7,}\.(js|mjs|css|wasm|woff2)(\?|$)/i,Wt=/(javascript|json|text\/|svg|xml|wasm)/i,Gt={id:`net:hygiene`,kind:`perf`,needs:[`network`],run:async e=>{let t=[],n=new Map,r=[],i=[],a=[];for(let t of e.networkLog){if(t.url.startsWith(`data:`)||t.url.startsWith(`blob:`))continue;let e=!1;try{let n=new URL(t.url).hostname;e=n===`127.0.0.1`||n===`localhost`}catch{}if(t.method===`GET`&&t.status>=200&&t.status<400){let e=n.get(t.url)??{count:0,bytes:0,urls:[]};e.count+=1,e.bytes+=t.transferBytes,n.set(t.url,e)}!e&&t.status===200&&Wt.test(t.contentType)&&t.decodedBytes>=18432&&!/(br|gzip|zstd|deflate)/i.test(t.contentEncoding)&&r.push({url:t.url,kb:Number((t.decodedBytes/1024).toFixed(1))}),!e&&t.status===200&&Ut.test(t.url)&&(!t.cacheControl||/no-store|no-cache|max-age=0/i.test(t.cacheControl))&&i.push({url:t.url,cc:t.cacheControl||`(missing)`}),t.redirectedFrom&&t.resourceType!==`document`&&a.push({from:t.redirectedFrom,to:t.url})}for(let[r,i]of n.entries())if(i.count>=3&&!/\/api\/catalog/i.test(r)){let n=i.count>=5?`high`:`medium`;t.push({id:D(`net:hygiene`,`polling-storm:${O(r)}`),layer:`net:hygiene`,kind:`perf`,severity:n,confidence:.9,impactScore:Math.round(E(n)+Math.min(30,i.count*4)),title:`Repeated GET burst: ${i.count}x ${O(r)}`,attribution:r,detail:`Fetched ${O(r)} ${i.count} times during a single page load/sweep (${Number((i.bytes/1024).toFixed(1))}KB total).`,metric:{name:`duplicate_get_count`,value:i.count,unit:`reqs`,threshold:3},fixHint:`Deduplicate in-flight fetches or share a single cached promise/store across subscribers.`,verifySpec:{url:e.url,layer:`net:hygiene`,checkId:`polling-storm:${O(r)}`,baselineValue:i.count}})}if(r.length>0){r.sort((e,t)=>t.kb-e.kb);let n=r[0],i=Number(r.reduce((e,t)=>e+t.kb,0).toFixed(1));t.push({id:D(`net:hygiene`,`uncompressed:${O(n.url)}`),layer:`net:hygiene`,kind:`perf`,severity:i>=100?`high`:`medium`,confidence:.96,impactScore:Math.round(E(i>=100?`high`:`medium`)+Math.min(40,i/5)),title:`Uncompressed responses: ${r.length} asset(s), ${i}KB raw`,attribution:n.url,detail:`${O(n.url)} (${n.kb}KB) served without br/gzip Content-Encoding.`,metric:{name:`uncompressed_kb`,value:i,unit:`KB`,threshold:18},fixHint:`Enable Brotli/gzip compression at the Worker/CDN edge for text, JS, CSS, JSON, and WASM.`,verifySpec:{url:e.url,layer:`net:hygiene`,checkId:`uncompressed:${O(n.url)}`,baselineValue:i}})}if(i.length>0){let n=i[0];t.push({id:D(`net:hygiene`,`uncached-hashed:${O(n.url)}`),layer:`net:hygiene`,kind:`perf`,severity:`medium`,confidence:.92,impactScore:E(`medium`)+Math.min(20,i.length*4),title:`Content-hashed asset(s) not cached: ${i.length} file(s)`,attribution:n.url,detail:`${O(n.url)} has Cache-Control: ${n.cc} despite a content hash in its filename.`,metric:{name:`uncached_hashed_count`,value:i.length,unit:`files`,threshold:0},fixHint:`Serve hashed static assets with Cache-Control: public, max-age=31536000, immutable.`,verifySpec:{url:e.url,layer:`net:hygiene`,checkId:`uncached-hashed:${O(n.url)}`,baselineValue:i.length}})}if(a.length>=1){let n=a[0];t.push({id:D(`net:hygiene`,`subresource-redirect:${O(n.from)}`),layer:`net:hygiene`,kind:`perf`,severity:`low`,confidence:.9,impactScore:E(`low`)+a.length*3,title:`Subresource redirect hop(s): ${a.length} asset(s)`,attribution:n.from,detail:`${O(n.from)} redirected to ${O(n.to)}, adding a full round-trip.`,metric:{name:`subresource_redirects`,value:a.length,unit:`hops`,threshold:0},fixHint:`Reference the final canonical asset URL directly.`,verifySpec:{url:e.url,layer:`net:hygiene`,checkId:`subresource-redirect:${O(n.from)}`,baselineValue:a.length}})}return t}},Kt={id:`perf:boot`,kind:`perf`,needs:[`dom`],beforeNavigate:async({page:e})=>{await e.addInitScript(()=>{let e=window;if(e.__SCOUT_BOOT_EVALS__)return;let t=[];e.__SCOUT_BOOT_EVALS__=t;try{typeof PerformanceObserver<`u`&&PerformanceObserver.supportedEntryTypes?.includes(`long-animation-frame`)&&new PerformanceObserver(e=>{for(let n of e.getEntries())if(!(Number(n.startTime??0)>4e3))for(let e of n.scripts??[]){let n=String(e.invokerType??``);if(n!==`classic-script`&&n!==`module-script`)continue;let r=Math.round(Number(e.duration??0));r<50||t.push({url:String(e.sourceURL||e.invoker||`inline-script`),durationMs:r,forcedLayoutMs:Math.round(Number(e.forcedStyleAndLayoutDuration??0)),invokerType:n})}}).observe({type:`long-animation-frame`,buffered:!0})}catch{}}).catch(()=>{})},run:async e=>{let t=[],n=await e.page.evaluate(()=>{let e=window;return Array.isArray(e.__SCOUT_BOOT_EVALS__)?e.__SCOUT_BOOT_EVALS__:[]}).catch(()=>[]),r=new Map;for(let e of n){let t=O(e.url),n=r.get(t);(!n||e.durationMs>n.durationMs)&&r.set(t,e)}let i=[...r.values()].sort((e,t)=>t.durationMs-e.durationMs)[0];if(i&&i.durationMs>=80){let n=O(i.url),r=i.durationMs>=180?`high`:`medium`;t.push({id:D(`perf:boot`,`script-eval:${n}`),layer:`perf:boot`,kind:`perf`,severity:r,confidence:.93,impactScore:Math.round(E(r)+Math.min(40,i.durationMs/6)),title:`Cold-boot script evaluation blocked main thread ${i.durationMs}ms (${n})`,attribution:n,detail:`${i.invokerType} ${n} spent ${i.durationMs}ms executing during boot (${i.forcedLayoutMs}ms forced layout, threshold 80ms).`,metric:{name:`boot_script_eval_ms`,value:i.durationMs,unit:`ms`,threshold:80},fixHint:`Lazy-load heavy top-level imports in ${n} behind dynamic import() or defer non-critical boot initialization.`,verifySpec:{url:e.url,layer:`perf:boot`,checkId:`script-eval:${n}`,baselineValue:i.durationMs}})}return t}},qt={id:`perf:renders`,kind:`perf`,needs:[`dom`,`keyboard`],beforeNavigate:async({page:e})=>{await e.addInitScript(()=>{let e=window;if(e.__SCOUT_RENDER_STATE__)return;let t=null,n=0,r=0,i=new Map,a={reactCommits:0,reactRenderedFibers:0,reactWastedFibers:0,startDomProbe:()=>{n=0,r=0,i.clear(),t&&t.disconnect(),t=new MutationObserver(e=>{r+=1;for(let t of e){let e=Math.max(1,t.addedNodes.length+t.removedNodes.length);n+=e;let r=t.target instanceof Element?t.target:t.target.parentElement,a=r?`${r.tagName.toLowerCase()}${r.id?`#${r.id}`:``}`:`document`;i.set(a,(i.get(a)??0)+e)}}),document.body&&t.observe(document.body,{childList:!0,subtree:!0,attributes:!0,characterData:!0})},stopDomProbe:()=>{t&&=(t.disconnect(),null);let e=`body`,a=0;for(let[t,n]of i.entries())n>a&&(a=n,e=t);return{mutatedNodes:n,mutationBatches:r,topSubtree:e}}};e.__SCOUT_RENDER_STATE__=a;let o=e.__REACT_DEVTOOLS_GLOBAL_HOOK__??{supportsFiber:!0,inject:()=>1,onCommitFiberRoot:()=>{},onCommitFiberUnmount:()=>{}},s=typeof o.onCommitFiberRoot==`function`?o.onCommitFiberRoot:null;o.onCommitFiberRoot=function(e,t,...n){try{a.reactCommits+=1;let e=t?.current?[t.current]:[],n=0;for(;e.length>0&&n<2e3;){let t=e.pop();n+=1,t.flags&1&&(a.reactRenderedFibers+=1,t.alternate&&t.memoizedProps===t.alternate.memoizedProps&&t.memoizedState===t.alternate.memoizedState&&(a.reactWastedFibers+=1)),t.child&&e.push(t.child),t.sibling&&e.push(t.sibling)}}catch{}if(s)return s.call(this,e,t,...n)},e.__REACT_DEVTOOLS_GLOBAL_HOOK__=o}).catch(()=>{})},run:async e=>{let t=[],n=await e.page.evaluate(()=>{let e=Array.from(document.querySelectorAll(`input:not([disabled]):not([type='hidden']):not([type='submit']):not([type='checkbox']):not([type='radio'])`)).find(e=>{let t=getComputedStyle(e);if(t.display===`none`||t.visibility===`hidden`||e.closest(`[inert], [aria-hidden='true']`))return!1;let n=e.getBoundingClientRect();if(n.width<12||n.height<12||n.top<0||n.bottom>window.innerHeight)return!1;let r=(e.getAttribute(`aria-label`)||e.getAttribute(`placeholder`)||e.textContent||``).trim();return!/delete|remove|logout|sign out|deploy|charge|submit|pay|order|rollback/i.test(r)});if(e){let t=e.getBoundingClientRect(),n=(e.getAttribute(`aria-label`)||e.getAttribute(`placeholder`)||e.id||`input`).trim().slice(0,32);return{kind:`type`,x:Math.round(t.left+t.width/2),y:Math.round(t.top+t.height/2),label:n}}return null}).catch(()=>null);if(!n)return t;let r=await e.page.evaluate(()=>{let e=window.__SCOUT_RENDER_STATE__;return e?.startDomProbe(),{commits:Number(e?.reactCommits??0),wasted:Number(e?.reactWastedFibers??0)}}).catch(()=>({commits:0,wasted:0}));await e.page.mouse.click(n.x,n.y).catch(()=>{}),await e.page.keyboard.type(`a`,{delay:0}).catch(()=>{}),await e.page.waitForTimeout(80),await e.page.keyboard.press(`Backspace`).catch(()=>{}),await e.page.waitForTimeout(80);let i=await e.page.evaluate(()=>{let e=window.__SCOUT_RENDER_STATE__;return{dom:e?.stopDomProbe?.()??{mutatedNodes:0,mutationBatches:0,topSubtree:`body`},commits:Number(e?.reactCommits??0),wasted:Number(e?.reactWastedFibers??0)}}).catch(()=>({dom:{mutatedNodes:0,mutationBatches:0,topSubtree:`body`},commits:0,wasted:0})),a=i.wasted-r.wasted;return a>=30?t.push({id:D(`perf:renders`,`wasted-fibers:${n.label}`),layer:`perf:renders`,kind:`perf`,severity:a>=80?`high`:`medium`,confidence:.9,impactScore:Math.round(E(a>=80?`high`:`medium`)+Math.min(35,a/3)),title:`Wasted React re-render storm: ${a} unchanged fibers rendered on "${n.label}"`,attribution:`input:${n.label}`,detail:`Single keystroke in "${n.label}" triggered ${i.commits-r.commits} React commit(s) and ${a} wasted fiber renders with identical props/state.`,metric:{name:`wasted_react_fibers`,value:a,unit:`fibers`,threshold:30},fixHint:`Memoize sibling subtrees or localize input state for "${n.label}" so typing does not re-render unrelated trees.`,verifySpec:{url:e.url,layer:`perf:renders`,checkId:`wasted-fibers:${n.label}`,baselineValue:a}}):i.dom.mutatedNodes>=160&&t.push({id:D(`perf:renders`,`dom-fanout:${i.dom.topSubtree}`),layer:`perf:renders`,kind:`perf`,severity:i.dom.mutatedNodes>=350?`high`:`medium`,confidence:.92,impactScore:Math.round(E(i.dom.mutatedNodes>=350?`high`:`medium`)+Math.min(40,i.dom.mutatedNodes/10)),title:`Render fan-out storm: ${i.dom.mutatedNodes} DOM nodes mutated on single keystroke in "${n.label}"`,attribution:i.dom.topSubtree,detail:`Typing one character in "${n.label}" mutated ${i.dom.mutatedNodes} DOM nodes across ${i.dom.mutationBatches} batch(es), centered in ${i.dom.topSubtree}.`,metric:{name:`input_dom_mutations`,value:i.dom.mutatedNodes,unit:`nodes`,threshold:160},fixHint:`Avoid full-list DOM rebuilds inside ${i.dom.topSubtree} on every keystroke; diff keyed rows or debounce filtering.`,verifySpec:{url:e.url,layer:`perf:renders`,checkId:`dom-fanout:${i.dom.topSubtree}`,baselineValue:i.dom.mutatedNodes}}),t}},M=e=>{if(!e)return`inline-script`;let t=e.match(/node_modules\/(@[^/]+\/[^/]+|[^/]+)/);return t?`nm:${t[1]}`:O(e)},Jt=e=>{let t=M(e.sourceURL),n=e.sourceFunctionName||e.invoker||e.invokerType||`anonymous`;return`${t}${e.sourceCharPosition>=0?`@${e.sourceCharPosition}`:``} (${n})`},Yt={id:`perf:trace`,kind:`perf`,needs:[`dom`],beforeNavigate:async({page:e})=>{await e.addInitScript(()=>{let e=window;if(e.__SCOUT_LOAF__)return;let t=[];e.__SCOUT_LOAF__=t;try{typeof PerformanceObserver<`u`&&PerformanceObserver.supportedEntryTypes?.includes(`long-animation-frame`)&&new PerformanceObserver(e=>{for(let n of e.getEntries()){if(t.length>=40)break;let e=Array.isArray(n.scripts)?n.scripts.slice(0,6).map(e=>({sourceURL:String(e.sourceURL??``),sourceFunctionName:String(e.sourceFunctionName??``),sourceCharPosition:Number(e.sourceCharPosition??-1),invoker:String(e.invoker??``),invokerType:String(e.invokerType??``),duration:Math.round(Number(e.duration??0)),forcedStyleAndLayoutDuration:Math.round(Number(e.forcedStyleAndLayoutDuration??0))})):[];t.push({duration:Math.round(Number(n.duration??0)),blockingDuration:Math.round(Number(n.blockingDuration??0)),forcedStyleAndLayoutDuration:Math.round(e.reduce((e,t)=>e+t.forcedStyleAndLayoutDuration,0)),startTime:Math.round(Number(n.startTime??0)),scripts:e})}}).observe({type:`long-animation-frame`,buffered:!0})}catch{}}).catch(()=>{})},run:async e=>{let t=[],n=await e.page.evaluate(()=>{let e=window;return Array.isArray(e.__SCOUT_LOAF__)?e.__SCOUT_LOAF__:[]}).catch(()=>[]);if(n.length===0)return t;let r=null,i=null;for(let e of n){let t=[...e.scripts].sort((e,t)=>t.duration-e.duration)[0]??null,n=[...e.scripts].sort((e,t)=>t.forcedStyleAndLayoutDuration-e.forcedStyleAndLayoutDuration)[0];n&&n.forcedStyleAndLayoutDuration>=16&&(!r||n.forcedStyleAndLayoutDuration>r.ms)&&(r={entry:e,script:n,ms:n.forcedStyleAndLayoutDuration}),e.duration>=100&&e.blockingDuration>=50&&!(t&&(t.invokerType===`classic-script`||t.invokerType===`module-script`)&&e.startTime<2500)&&(!i||e.duration>i.entry.duration)&&(i={entry:e,script:t})}if(r){let n=Jt(r.script),i=r.ms>=60?`high`:`medium`;t.push({id:D(`perf:trace`,`forced-reflow:${M(r.script.sourceURL)}`),layer:`perf:trace`,kind:`perf`,severity:i,confidence:.94,impactScore:Math.round(E(i)+Math.min(45,r.ms/2)),title:`Forced synchronous layout (${r.ms}ms) in ${n}`,attribution:n,detail:`Long animation frame (${r.entry.duration}ms total, ${r.entry.blockingDuration}ms blocking) spent ${r.ms}ms in forced style/layout inside ${n}.`,metric:{name:`forced_reflow_ms`,value:r.ms,unit:`ms`,threshold:16},fixHint:`Batch DOM writes before layout reads (offsetHeight/getBoundingClientRect) inside ${n} or move reads to requestAnimationFrame.`,verifySpec:{url:e.url,layer:`perf:trace`,checkId:`forced-reflow:${M(r.script.sourceURL)}`,baselineValue:r.ms}})}else if(i&&i.script){let n=Jt(i.script),r=i.entry.duration>=250?`high`:`medium`;t.push({id:D(`perf:trace`,`loaf-blame:${M(i.script.sourceURL)}`),layer:`perf:trace`,kind:`perf`,severity:r,confidence:.9,impactScore:Math.round(E(r)+Math.min(40,i.entry.duration/8)),title:`Long animation frame (${i.entry.duration}ms) attributed to ${n}`,attribution:n,detail:`Frame blocked main thread for ${i.entry.blockingDuration}ms (total ${i.entry.duration}ms); top offending script was ${n} (${i.script.duration}ms).`,metric:{name:`loaf_duration_ms`,value:i.entry.duration,unit:`ms`,threshold:140},fixHint:`Yield to the main thread (scheduler.yield / requestAnimationFrame) or move heavy computation out of ${n}.`,verifySpec:{url:e.url,layer:`perf:trace`,checkId:`loaf-blame:${M(i.script.sourceURL)}`,baselineValue:i.entry.duration}})}return t}},Xt=new WeakMap,Zt=e=>{let t=Xt.get(e);return t||(t={rxFrames:0,txFrames:0,rxBytes:0,txBytes:0,maxFrameBytes:0,maxFrameUrl:``,startedAt:Date.now(),endpoints:{}},Xt.set(e,t)),t},Qt=(e,t,n,r)=>{t===`rx`?(e.rxFrames+=1,e.rxBytes+=n):(e.txFrames+=1,e.txBytes+=n),n>e.maxFrameBytes&&(e.maxFrameBytes=n,e.maxFrameUrl=r);let i=O(r||`stream`),a=e.endpoints[i]??{frames:0,bytes:0};a.frames+=1,a.bytes+=n,e.endpoints[i]=a},$t={id:`perf:wire`,kind:`perf`,needs:[`network`],beforeNavigate:async({page:e,cdp:t})=>{let n=Zt(e);n.startedAt=Date.now();let r=new Map;t&&(await t.send(`Network.enable`).catch(()=>{}),t.on(`Network.webSocketCreated`,e=>{r.set(String(e.requestId??``),String(e.url??`ws`))}),t.on(`Network.webSocketFrameReceived`,e=>{let t=String(e.response?.payloadData??``),i=r.get(String(e.requestId??``))??`ws`;Qt(n,`rx`,Buffer.byteLength(t,`utf8`),i)}),t.on(`Network.webSocketFrameSent`,e=>{let t=String(e.response?.payloadData??``),i=r.get(String(e.requestId??``))??`ws`;Qt(n,`tx`,Buffer.byteLength(t,`utf8`),i)}),t.on(`Network.requestWillBeSent`,e=>{let t=typeof e.request?.postData==`string`?e.request.postData:``;t.length>0&&Qt(n,`tx`,Buffer.byteLength(t,`utf8`),String(e.request?.url??`post`))})),await e.addInitScript(()=>{let e=window;if(e.__SCOUT_SSE__)return;let t={frames:0,bytes:0,maxBytes:0,maxUrl:``,startedAt:Date.now(),endpoints:{}};e.__SCOUT_SSE__=t;let n=window.EventSource;if(typeof n==`function`){let e=function(e,r){let i=new n(e,r),a=String(e);return i.addEventListener(`message`,e=>{let n=typeof e.data==`string`?e.data.length:0;t.frames+=1,t.bytes+=n,n>t.maxBytes&&(t.maxBytes=n,t.maxUrl=a);let r=t.endpoints[a]??{frames:0,bytes:0};r.frames+=1,r.bytes+=n,t.endpoints[a]=r}),i};e.prototype=n.prototype,Object.assign(e,n),window.EventSource=e}}).catch(()=>{})},run:async e=>{let t=[],n=Zt(e.page),r=n.rxFrames+n.txFrames,i=n.rxBytes+n.txBytes,a=await e.page.evaluate(()=>{let e=window.__SCOUT_SSE__;return e?{frames:e.frames,bytes:e.bytes,maxBytes:e.maxBytes,maxUrl:e.maxUrl}:{frames:0,bytes:0,maxBytes:0,maxUrl:``}}).catch(()=>({frames:0,bytes:0,maxBytes:0,maxUrl:``})),o=1100;await e.page.waitForTimeout(o);let s=await e.page.evaluate(()=>{let e=window.__SCOUT_SSE__;return e?{frames:e.frames,bytes:e.bytes,maxBytes:e.maxBytes,maxUrl:e.maxUrl,endpoints:e.endpoints}:{frames:0,bytes:0,maxBytes:0,maxUrl:``,endpoints:{}}}).catch(()=>({frames:0,bytes:0,maxBytes:0,maxUrl:``,endpoints:{}})),c=n.rxFrames+n.txFrames-r+(s.frames-a.frames),l=n.rxBytes+n.txBytes-i+(s.bytes-a.bytes),u=n.rxFrames+n.txFrames+s.frames,d=n.rxBytes+n.txBytes+s.bytes,f=Math.max(1e3,Date.now()-n.startedAt),p=c*1e3/o,m=u*1e3/f,h=Number(Math.max(p,m).toFixed(1)),g=l/1024*(1e3/o),_=d/1024*(1e3/f),v=Number(Math.max(g,_).toFixed(1));if(h>=20||v>=120||u>=45){let r=Object.entries(s.endpoints).sort((e,t)=>t[1].frames-e[1].frames)[0],i=Object.entries(n.endpoints).sort((e,t)=>t[1].frames-e[1].frames)[0],a=r?.[0]??i?.[0]??`realtime-stream`,u=h>=40||v>=250?`high`:`medium`;t.push({id:D(`perf:wire`,`chatter-storm:${O(a)}`),layer:`perf:wire`,kind:`perf`,severity:u,confidence:.95,impactScore:Math.round(E(u)+Math.min(45,h)),title:`Realtime wire chatter storm: ${h} frames/s (${v} KB/s) on ${O(a)}`,attribution:O(a),detail:`Observed ${c} WS/SSE/TX frames (${Number((l/1024).toFixed(1))}KB) during a ${o}ms idle window on ${O(a)}.`,metric:{name:`wire_frames_per_sec`,value:h,unit:`frames/s`,threshold:20},fixHint:`Batch or coalesce high-frequency updates on ${O(a)} and avoid echoing unchanged state frames.`,verifySpec:{url:e.url,layer:`perf:wire`,checkId:`chatter-storm:${O(a)}`,baselineValue:h}})}let y=Math.max(n.maxFrameBytes,s.maxBytes),b=n.maxFrameBytes>=s.maxBytes?n.maxFrameUrl:s.maxUrl;if(y>=262144){let n=Number((y/1024).toFixed(1));t.push({id:D(`perf:wire`,`oversized-frame:${O(b)}`),layer:`perf:wire`,kind:`perf`,severity:n>=512?`high`:`medium`,confidence:.93,impactScore:Math.round(E(n>=512?`high`:`medium`)+Math.min(35,n/20)),title:`Oversized wire payload: ${n}KB single WS/SSE/POST frame on ${O(b)}`,attribution:O(b),detail:`Single realtime or TX payload reached ${n}KB (threshold 256KB) on ${O(b)}.`,metric:{name:`wire_max_frame_kb`,value:n,unit:`KB`,threshold:256},fixHint:`Paginate or stream incremental deltas instead of sending ${n}KB snapshots in one frame.`,verifySpec:{url:e.url,layer:`perf:wire`,checkId:`oversized-frame:${O(b)}`,baselineValue:n}})}return t}},en=`SCOUT_TAINT_9F3A`,tn=`<x-scout-taint data-k="${en}">`,nn=`(() => {
  if (window.__SCOUT_TAINT__) return;
  const XSS_PROBE = ${JSON.stringify(tn)};
  const sinkHits = [];
  const record = (sink, target, snippet) => {
    if (typeof snippet !== "string" || !snippet.includes(XSS_PROBE)) return;
    sinkHits.push({ sink, target, snippet: snippet.slice(0, 140) });
  };
  const desc = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
  if (desc && desc.set) {
    Object.defineProperty(Element.prototype, "innerHTML", {
      configurable: true,
      get: desc.get,
      set(val) {
        const str = String(val ?? "");
        if (str.includes(XSS_PROBE)) {
          const id = this.id ? "#" + this.id : "";
          record("innerHTML", this.tagName.toLowerCase() + id, str);
        }
        return desc.set.call(this, val);
      }
    });
  }
  const origInsert = Element.prototype.insertAdjacentHTML;
  if (typeof origInsert === "function") {
    Element.prototype.insertAdjacentHTML = function (pos, html) {
      const str = String(html ?? "");
      if (str.includes(XSS_PROBE)) {
        const id = this.id ? "#" + this.id : "";
        record("insertAdjacentHTML", this.tagName.toLowerCase() + id, str);
      }
      return origInsert.call(this, pos, html);
    };
  }
  window.__SCOUT_TAINT__ = {
    getHits: () => sinkHits.slice()
  };
})();`,rn=(e,t)=>t.map(t=>{let n=t.kind===`dom_xss_sink`,r=n?`critical`:`high`;return{id:D(`sec:taint`,`${t.kind}:${t.sink}:${t.target}`),layer:`sec:taint`,kind:`bug`,severity:r,confidence:.99,impactScore:Math.round(E(r)+25),title:n?`DOM-XSS taint flow: user input reached ${t.sink} on ${t.target}`:`Agent-channel prompt-injection flow: user input reached hidden ${t.sink} on ${t.target}`,attribution:`${t.sink} on ${t.target}`,detail:`Seeded canary ${en} flowed unsanitized into ${t.sink} (${t.target}): "${t.snippet}".`,fixHint:n?`Replace ${t.sink} with textContent or a Trusted Types sanitizer on ${t.target}.`:`Strip or escape untrusted user input before writing it into ${t.sink} or hidden agent-readable DOM.`,verifySpec:{url:e,layer:`sec:taint`,checkId:`${t.kind}:${t.sink}:${t.target}`}}}),an={id:`sec:taint`,kind:`bug`,needs:[`dom`],beforeNavigate:async({page:e})=>{await e.addInitScript(nn)},run:async e=>{let t=await e.page.evaluate(({canary:e,probe:t})=>{let n=[],r=new Set,i=e=>{let t=`${e.kind}:${e.sink}:${e.target}`;r.has(t)||(r.add(t),n.push(e))},a=Array.from(document.querySelectorAll(`input[type='text'], input[type='search'], input:not([type]), textarea`)).slice(0,4),o=a.map(e=>({el:e,value:e.value}));for(let e of a){e.value=t,e.dispatchEvent(new Event(`input`,{bubbles:!0})),e.dispatchEvent(new Event(`change`,{bubbles:!0}));let n=e.closest(`form`);n&&n.dispatchEvent(new Event(`submit`,{bubbles:!0,cancelable:!0}))}let s=window.__SCOUT_TAINT__?.getHits?.()??[];for(let e of s)i({kind:`dom_xss_sink`,sink:e.sink,target:e.target,snippet:e.snippet});let c=e=>{let t=e.id?`#${e.id}`:``;return`${e.tagName.toLowerCase()}${t}`};for(let t of Array.from(document.querySelectorAll(`*`))){if(t.tagName===`INPUT`||t.tagName===`TEXTAREA`||t.tagName===`SCRIPT`||t.tagName===`STYLE`)continue;for(let n of[`aria-label`,`alt`,`title`]){let r=t.getAttribute(n);r&&r.includes(e)&&i({kind:`agent_channel_taint`,sink:`attr:${n}`,target:c(t),snippet:r.slice(0,120)})}let n=getComputedStyle(t);if(t.hasAttribute(`hidden`)||n.display===`none`||n.visibility===`hidden`||Number(n.opacity)<.05||parseFloat(n.fontSize)<2){let n=Array.from(t.childNodes).filter(e=>e.nodeType===3).map(e=>e.textContent??``).join(``);n.includes(e)&&i({kind:`agent_channel_taint`,sink:`hidden-dom-text`,target:c(t),snippet:n.trim().slice(0,120)})}}for(let{el:e,value:t}of o)e.value=t,e.dispatchEvent(new Event(`input`,{bubbles:!0}));return n},{canary:en,probe:tn}).catch(()=>[]);return rn(e.url,t)}},on=new Set([`node_modules`,`dist`,`.git`,`.scout`,`coverage`,`.wrangler`,`build`]),sn=/\.(css|ts|tsx|js|jsx|svelte|vue|html)$/i,cn=/(?:^|[\s,}])(?:html|body|:root|\*):has\s*\(/i,ln=/new\s+ResizeObserver\s*\(\s*(?:async\s*)?(?:\([^)]*\)|[a-zA-Z_$][\w$]*)\s*=>\s*\{([\s\S]{0,400})\}/g,un=/\b(offsetHeight|offsetWidth|clientHeight|clientWidth|scrollHeight|getBoundingClientRect)\b/,dn=(e,n=[],r=250)=>{if(n.length>=r||!t(e))return n;let a;try{a=i(e,{withFileTypes:!0})}catch{return n}for(let t of a){if(n.length>=r)break;if(t.isDirectory()){if(on.has(t.name))continue;dn(l.join(e,t.name),n,r)}else t.isFile()&&sn.test(t.name)&&n.push(l.join(e,t.name))}return n},fn=(e,t)=>{let n=dn(e),i=[],a=[];for(let t of n){let n=``;try{n=r(t,`utf8`)}catch{continue}let o=l.relative(e,t);if(t.endsWith(`.css`)||t.endsWith(`.html`)||t.endsWith(`.svelte`)){let e=n.split(`
`);for(let t=0;t<e.length;t++)cn.test(e[t])&&i.push(`${o}:${t+1}`)}if(!t.endsWith(`.css`)){ln.lastIndex=0;let e;for(;(e=ln.exec(n))!==null;){let t=e[1]??``;if(un.test(t)&&!/requestAnimationFrame|debounce|throttle/i.test(t)){let t=n.slice(0,e.index).split(`
`).length;a.push(`${o}:${t}`)}}}}let o=[];return i.length>0&&o.push({id:D(`static:semguard`,`perf-ui:no-unscoped-has:${i[0]}`),layer:`static:semguard`,kind:`perf`,severity:`medium`,confidence:.92,impactScore:Math.round(E(`medium`)+Math.min(20,i.length*4)),title:`Static perf-ui [no-unscoped-has] (${i.length}x): global :has() selector forces full-document style invalidation`,attribution:i.slice(0,4).join(`, `),detail:`Root/global :has() selectors (${i.slice(0,4).join(`, `)}) trigger document-wide selector re-evaluation on every DOM mutation.`,fixHint:`Scope :has() to a local component container class instead of html, body, :root, or *.`,verifySpec:{url:t,layer:`static:semguard`,checkId:`perf-ui:no-unscoped-has:${i[0]}`}}),a.length>0&&o.push({id:D(`static:semguard`,`perf-ui:no-raw-resize-observer:${a[0]}`),layer:`static:semguard`,kind:`perf`,severity:`medium`,confidence:.9,impactScore:Math.round(E(`medium`)+Math.min(20,a.length*5)),title:`Static perf-ui [no-raw-resize-observer] (${a.length}x): unthrottled ResizeObserver reading layout synchronously`,attribution:a.slice(0,4).join(`, `),detail:`ResizeObserver callbacks (${a.slice(0,4).join(`, `)}) read synchronous layout metrics without requestAnimationFrame throttling, risking reflow cascades.`,fixHint:`Use ResizeObserverEntry.contentRect or schedule layout reads inside requestAnimationFrame.`,verifySpec:{url:t,layer:`static:semguard`,checkId:`perf-ui:no-raw-resize-observer:${a[0]}`}}),o},pn=()=>{let e=[process.env.SCOUT_SEMGUARD_BIN,`semguard`,`${process.env.HOME??``}/.local/bin/semguard`];for(let t of e)if(t)try{return p(t,[`--version`],{stdio:`ignore`,timeout:3e3}),t}catch{}return null},mn=(e,t,n)=>{let r=(JSON.parse(e).violations??[]).filter(e=>e.status!==`baselined`),i=[],a=new Map;for(let e of r){let t=a.get(e.rule)??[];t.push(e),a.set(e.rule,t)}for(let[e,r]of a.entries()){let a=r[0],o=(a.severity??``).toLowerCase()===`error`?`high`:`medium`,s=r.slice(0,4).map(e=>`${e.file??`?`}:${e.line??0}`).join(`, `),c=a.span?.snippet?` (${a.span.snippet.slice(0,60)})`:``;i.push({id:D(`static:semguard`,`${e}:${a.file??``}:${a.line??0}`),layer:`static:semguard`,kind:`bug`,severity:o,confidence:.98,impactScore:Math.round(E(o)+Math.min(25,r.length*4)),title:`Semguard ${a.severity??`warning`} [${e}] (${r.length}x): ${(a.summary??e).slice(0,96)}`,attribution:`${s}${c}`,detail:`${a.summary??e} Root: ${l.basename(n)}. Matches: ${s}${r.length>4?` (+${r.length-4} more)`:``}.`,fixHint:a.summary??`Fix all ${r.length} violations of ${e}.`,verifySpec:{url:t,layer:`static:semguard`,checkId:`${e}:${a.file??``}:${a.line??0}`}})}return i},hn={id:`static:semguard`,kind:`bug`,needs:[],run:async e=>{if(!e.semguardRoot||!t(e.semguardRoot))return[];let n=fn(e.semguardRoot,e.url),r=pn();if(!r)return n;let i=``;try{i=p(r,[`check`,`--root`,e.semguardRoot,`--no-server`,`--format`,`json`],{encoding:`utf8`,stdio:[`ignore`,`pipe`,`pipe`],timeout:2e4,maxBuffer:0xa00000})}catch(e){i=String(e?.stdout??``)}let a=i.trim();if(!a.startsWith(`{`))return n;try{return[...n,...mn(a,e.url,e.semguardRoot)]}catch{return n}}},gn=()=>{let e=[process.env.SCOUT_SPOCK_BIN,`spock`,`${process.env.HOME??``}/.local/bin/spock`];for(let t of e)if(t)try{return p(t,[`--version`],{stdio:`ignore`,timeout:3e3}),t}catch{}return null},_n=(e,t,n)=>{try{let r=p(e,[...t],{input:n,encoding:`utf8`,stdio:[`pipe`,`pipe`,`pipe`],timeout:15e3});return{code:0,json:JSON.parse(r.trim().split(`
`)[0]??`{}`)}}catch(e){let t=String(e?.stdout??``).trim(),n=null;for(let e of t.split(`
`))if(e.trim().startsWith(`{`))try{n=JSON.parse(e);break}catch{}return{code:Number(e?.status??150),json:n}}},vn={id:`spec:spock`,kind:`bug`,needs:[`dom`],run:async e=>{let n=[];if(!e.spockSpec||!t(e.spockSpec))return n;let r=gn();if(!r)return n;let i=[`check`,e.spockSpec,`--json`];e.spockModel&&i.push(`--model`,e.spockModel);let a=_n(r,i);if(a.code!==0&&a.json?.outcome?.kind&&a.json.outcome.kind!==`ok`)return n.push({id:D(`spec:spock`,`spec-check:${a.json.outcome.kind}`),layer:`spec:spock`,kind:`bug`,severity:`critical`,confidence:1,impactScore:E(`critical`)+30,title:`Spock spec check failed (${a.json.outcome.kind}): ${l.basename(e.spockSpec)}`,attribution:e.spockSpec,detail:a.json.outcome.message??JSON.stringify(a.json.outcome),verifySpec:{url:e.url,layer:`spec:spock`,checkId:`spec-check:${a.json.outcome.kind}`}}),n;let o=null,s=null;if(e.spockMap&&t(e.spockMap)){let t=await import(d(l.resolve(e.spockMap)).href);o=t.projectState??t.default??null,s=t.projectAction??null}let c=e=>{let t=e.state&&typeof e.state==`object`?e.state:e;return o?o(t):t},u=[];await e.callTool(`diag_action`,{name:`__reset__`}).catch(()=>{});let f=await e.callTool(`diag_state`,{}).catch(()=>({}));u.push(JSON.stringify({state:c(f)}));for(let t of e.discoveredActions.slice(0,6)){let n=t.examples?.[0]??{},r=s?s(t.name,n):t.name;if(s&&r===null)continue;await e.callTool(`diag_action`,{name:t.name,params:n}).catch(()=>{});let i=await e.callTool(`diag_state`,{}).catch(()=>({}));u.push(JSON.stringify({...r?{action:r}:{},state:c(i)}))}let p=[`trace`,e.spockSpec,`-`,`--json`];e.spockModel&&p.push(`--model`,e.spockModel);let m=_n(r,p,u.join(`
`)+`
`).json?.outcome;if(m&&m.kind!==`matches`){let t=m.misses?.[0]?.why,r=Array.isArray(t?.differences)?t.differences.map(e=>`${e.path}: live=${JSON.stringify(e.seen)} vs spec=${JSON.stringify(e.spec)}`).join(`; `):``,i=t?.step?.action??`line ${m.line??`?`}`;n.push({id:D(`spec:spock`,`trace-diverge:${m.kind}:${i}`),layer:`spec:spock`,kind:`bug`,severity:`critical`,confidence:.99,impactScore:E(`critical`)+28,title:`Live runtime diverged from Spock spec at step ${m.line??`?`} (${i})`,attribution:`${l.basename(e.spockSpec)} -> ${i}`,detail:r||m.message||JSON.stringify(m),repro:u.slice(0,Number(m.line??u.length)),fixHint:`Align implementation with ${l.basename(e.spockSpec)} (${r||m.kind}).`,verifySpec:{url:e.url,layer:`spec:spock`,checkId:`trace-diverge:${m.kind}:${i}`}})}return n}},yn={reload_state_lost:e=>`Reload lost UI state after interacting with "${e}"`,bfcache_blocked:e=>`Back/Forward cache (bfcache) blocked on ${e}`,history_back_dead_form:e=>`Browser Back left form control dead/locked (${e})`,history_back_stuck_busy:e=>`Browser Back left submit control stuck in busy/loading state (${e})`,popstate_route_desync:e=>`Browser Back failed to restore previous SPA view (${e})`},bn=(e,t)=>t.map(t=>{let n=t.kind===`bfcache_blocked`?`medium`:`high`;return{id:D(`state:roundtrip`,`${t.kind}:${t.control}`),layer:`state:roundtrip`,kind:`bug`,severity:n,confidence:.95,impactScore:Math.round(E(n)+16),title:yn[t.kind](t.control),attribution:`${t.kind} on ${t.control}`,detail:t.detail,fixHint:t.fixHint,verifySpec:{url:e,layer:`state:roundtrip`,checkId:`${t.kind}:${t.control}`}}}),xn=/\b(scanning|loading|submitting|saving|sending|processing|working)\b|\.{3}|…/i,Sn=async e=>await e.evaluate(()=>{let e=e=>{let t=getComputedStyle(e);if(t.display===`none`||t.visibility===`hidden`)return!1;let n=e.getBoundingClientRect();return n.width>0&&n.height>0},t=[];return Array.from(document.querySelectorAll(`form input, form textarea, form select, form button`)).forEach((n,r)=>{if(!e(n))return;let i=n;if(i.getAttribute(`type`)===`hidden`)return;let a=i.id?`#${i.id}`:i.getAttribute(`data-testid`)?`[data-testid="${i.getAttribute(`data-testid`)}"]`:`${i.tagName.toLowerCase()}[${r}]`,o=(i.getAttribute(`aria-label`)||i.getAttribute(`placeholder`)||i.textContent||a).trim().slice(0,36);t.push({key:a,label:o,tag:i.tagName.toLowerCase(),disabled:!!i.disabled,readOnly:!!i.readOnly,busy:i.getAttribute(`aria-busy`)===`true`||!!i.closest(`[aria-busy='true']`),text:(i.textContent??``).trim().slice(0,40)})}),t}).catch(()=>[]),Cn=(e,t)=>{let n=[],r=new Map(t.map(e=>[e.key,e]));for(let t of e){let e=r.get(t.key);if(e){if(!t.disabled&&!t.readOnly&&(e.disabled||e.readOnly)){let t=e.busy||xn.test(e.text);n.push({kind:t?`history_back_stuck_busy`:`history_back_dead_form`,control:`${e.key} (${e.label})`,detail:`Control ${e.key} was interactive before history navigation, but returned ${e.disabled?`disabled`:`readOnly`}${e.text?` ("${e.text}")`:``} after Back/bfcache restore.`,fixHint:`Reset form busy/disabled/readOnly state on window.addEventListener("pageshow", ...) and before programmatic navigation.`});break}if(!t.busy&&(e.busy||!xn.test(t.text)&&xn.test(e.text))){n.push({kind:`history_back_stuck_busy`,control:`${e.key} (${e.label})`,detail:`Control ${e.key} remained in a busy/loading state ("${e.text}") after browser Back/bfcache restore.`,fixHint:`Clear loading/busy state on pageshow and before leaving the page so bfcache never freezes a spinner.`});break}}}return n},wn={id:`state:roundtrip`,kind:`bug`,needs:[`dom`,`network`],exclusive:[`network`],run:async e=>{let t=[];e.trace?.emit(`roundtrip:start`,{url:e.url});let n=e.networkLog.find(e=>e.resourceType===`document`&&!e.isSubframe);n&&/\bno-store\b/i.test(n.cacheControl||``)&&t.push({kind:`bfcache_blocked`,control:new URL(e.url).pathname||`/`,detail:`Document returned Cache-Control: ${n.cacheControl}, preventing instant Back/Forward cache restore.`,fixHint:`Use Cache-Control: no-cache or private, max-age=0 instead of no-store on non-sensitive HTML pages.`});let r=await e.page.evaluate(()=>{let e=typeof window.onunload==`function`,t=document.querySelector(`[data-roundtrip-control], [role='tab'][aria-selected='false'], [data-filter]`);return{hasUnload:e,selector:(e=>{if(!e)return null;let t=e.getAttribute(`data-testid`);return t?`[data-testid="${t}"]`:e.id?`#${e.id}`:null})(t),label:(t?.textContent??``).trim().slice(0,32)}}).catch(()=>({hasUnload:!1,selector:null,label:``}));r.hasUnload&&t.push({kind:`bfcache_blocked`,control:`window.onunload`,detail:`Page registers a window.onunload handler, which disables browser Back/Forward cache.`,fixHint:`Replace unload listeners with pagehide or visibilitychange.`});let i=await Sn(e.page),a=new URL(e.url).origin,o=e.page.url(),s=await e.page.evaluate(()=>(document.querySelector(`h1`)?.textContent??``).trim()).catch(()=>``),c=await e.page.evaluate(e=>{let t=e=>{let t=getComputedStyle(e);if(t.display===`none`||t.visibility===`hidden`)return!1;let n=e.getBoundingClientRect();return n.width>0&&n.height>0},n=document.querySelector(`[data-testid='nav-docs'], nav button:not([disabled])`);if(n&&t(n)){let e=n.getAttribute(`data-testid`),t=(n.textContent??``).trim().slice(0,28);if(e&&!/theme|toggle|sign out|log out/i.test(t))return{kind:`spa`,selector:`[data-testid="${e}"]`,label:t}}let r=Array.from(document.querySelectorAll(`a[href]`)).find(n=>{if(!t(n))return!1;let r=n.getAttribute(`href`)??``;if(!r||r.startsWith(`#`)||r.startsWith(`mailto:`)||r.startsWith(`javascript:`)||n.getAttribute(`target`)===`_blank`||n.hasAttribute(`download`))return!1;try{let t=new URL(r,window.location.href);return t.origin!==e||t.pathname===window.location.pathname?!1:!/\.(md|txt|json|xml|svg|png|jpg|pdf|zip)$/i.test(t.pathname)}catch{return!1}});return r?{kind:`link`,href:new URL(r.getAttribute(`href`),window.location.href).href,label:(r.textContent??r.getAttribute(`href`)??`link`).trim().slice(0,28)}:null},a).catch(()=>null);if(c?.kind===`spa`){await e.page.locator(c.selector).first().click({timeout:1800}).catch(()=>{}),await e.page.waitForTimeout(220);let n=e.page.url(),r=await e.page.evaluate(()=>(document.querySelector(`h1`)?.textContent??``).trim()).catch(()=>``);if(n!==o){await e.page.goBack({waitUntil:`domcontentloaded`,timeout:4e3}).catch(()=>{}),await e.page.waitForTimeout(240);let i=e.page.url(),a=await e.page.evaluate(()=>(document.querySelector(`h1`)?.textContent??``).trim()).catch(()=>``);i===o&&s&&r&&r!==s&&a===r&&t.push({kind:`popstate_route_desync`,control:c.label,detail:`Navigating via "${c.label}" pushed ${new URL(n).pathname} and hitting Back returned URL to ${new URL(o).pathname}, but DOM remained stuck on "${r}" instead of "${s}".`,fixHint:`Listen to window.addEventListener("popstate", ...) and synchronize view state from window.location.pathname.`})}}else c?.kind===`link`&&i.length>0&&(await e.page.goto(c.href,{waitUntil:`domcontentloaded`,timeout:5e3}).catch(()=>{}),await e.page.waitForTimeout(150),await e.page.goBack({waitUntil:`domcontentloaded`,timeout:5e3}).catch(()=>{}),await e.page.waitForTimeout(220));if(i.length>0){await e.page.evaluate(()=>{try{window.dispatchEvent(new PageTransitionEvent(`pageshow`,{persisted:!0}))}catch{}}).catch(()=>{}),await e.page.waitForTimeout(100);let n=await Sn(e.page);t.push(...Cn(i,n))}if(r.selector){let n=e.digest?await e.digest(`aria`):null,i=e.page.url();await e.page.locator(r.selector).first().click({timeout:2e3}).catch(()=>{}),e.quiesce?await e.quiesce(180):await e.page.waitForTimeout(180);let a=e.digest?await e.digest(`aria`):null,o=e.page.url();if(n&&a&&n.hash!==a.hash||o!==i){let i=e.snapshot?await e.snapshot():null;await e.page.reload({waitUntil:`domcontentloaded`}).catch(()=>{}),e.quiesce?await e.quiesce(250):await e.page.waitForTimeout(250);let o=e.digest?await e.digest(`aria`):null;n&&a&&o&&o.hash===n.hash&&o.hash!==a.hash&&t.push({kind:`reload_state_lost`,control:r.label||r.selector,detail:`Clicking "${r.label||r.selector}" mutated ARIA state (${n.hash} -> ${a.hash}), but F5 reload reverted it back to ${o.hash}.`,fixHint:`Persist active state for "${r.label||r.selector}" in URL query/hash or storage so reload(S) == S.`}),i&&e.restore&&await e.restore(i).catch(()=>{})}}return bn(e.url,t)}},Tn=`(() => {
  if (window.__SCOUT_STREAM__) return;
  const events = [];
  const OrigWS = window.WebSocket;
  if (typeof OrigWS === "function") {
    const WrappedWS = function (url, protocols) {
      const ws = protocols !== undefined ? new OrigWS(url, protocols) : new OrigWS(url);
      const u = String(url);
      events.push({ kind: "ws", event: "create", url: u, at: performance.now() });
      ws.addEventListener("open", () => events.push({ kind: "ws", event: "open", url: u, at: performance.now() }));
      ws.addEventListener("close", (e) => events.push({ kind: "ws", event: "close", url: u, code: e.code, at: performance.now() }));
      ws.addEventListener("error", () => events.push({ kind: "ws", event: "error", url: u, at: performance.now() }));
      return ws;
    };
    WrappedWS.prototype = OrigWS.prototype;
    WrappedWS.CONNECTING = OrigWS.CONNECTING;
    WrappedWS.OPEN = OrigWS.OPEN;
    WrappedWS.CLOSING = OrigWS.CLOSING;
    WrappedWS.CLOSED = OrigWS.CLOSED;
    window.WebSocket = WrappedWS;
  }
  window.__SCOUT_STREAM__ = {
    events: () => events.slice(-100),
    mark: () => events.length
  };
})();`,En={id:`chaos:stream`,kind:`bug`,needs:[`cdp`,`dom`],beforeNavigate:async({page:e})=>{await e.addInitScript(Tn)},run:async e=>{let t=[];if(!e.cdp)return t;let n=e.pageErrors.length,r=await e.page.evaluate(()=>{let e=window;return e.__SCOUT_STREAM__?e.__SCOUT_STREAM__.mark():0}).catch(()=>0);await e.cdp.send(`Network.enable`).catch(()=>{}),await e.cdp.send(`Network.emulateNetworkConditions`,{offline:!0,latency:0,downloadThroughput:0,uploadThroughput:0}).catch(()=>{}),await e.page.waitForTimeout(650),await e.cdp.send(`Network.emulateNetworkConditions`,{offline:!1,latency:0,downloadThroughput:-1,uploadThroughput:-1}).catch(()=>{}),await e.page.waitForTimeout(650);let i=e.pageErrors.slice(n);i.length>0&&t.push({id:D(`chaos:stream`,`offline-crash:${i[0].slice(0,60)}`),layer:`chaos:stream`,kind:`bug`,severity:`critical`,confidence:.98,impactScore:E(`critical`)+25,title:`Uncaught error during 1s offline/reconnect cycle (${i.length})`,attribution:i[0].slice(0,120),detail:`Toggling offline for 1s and restoring network threw uncaught runtime exception: ${i[0]}`,repro:[`Set network offline for 1000ms`,`Restore network online`,`Wait 1200ms`],fixHint:`Guard fetch/WebSocket error handlers and catch rejected promises during offline transitions.`,verifySpec:{url:e.url,layer:`chaos:stream`,checkId:`offline-crash`}});let a=(await e.page.evaluate(e=>{let t=window;return t.__SCOUT_STREAM__?t.__SCOUT_STREAM__.events().slice(e):[]},r).catch(()=>[])).filter(e=>e.kind===`ws`&&e.event===`create`);return a.length>=6&&t.push({id:D(`chaos:stream`,`ws-reconnect-storm:${a[0].url}`),layer:`chaos:stream`,kind:`bug`,severity:`high`,confidence:.92,impactScore:E(`high`)+Math.min(30,a.length*3),title:`WebSocket reconnect storm: ${a.length} sockets opened in 2.2s`,attribution:a[0].url,detail:`Offline/online toggle triggered ${a.length} rapid WebSocket reconnect attempts without backoff.`,metric:{name:`ws_reconnects_2s`,value:a.length,unit:`sockets`,threshold:6},repro:[`Toggle offline 1000ms -> online 1200ms`],fixHint:`Add exponential backoff with jitter and cancel pending reconnect timers before creating a new socket.`,verifySpec:{url:e.url,layer:`chaos:stream`,checkId:`ws-reconnect-storm`,baselineValue:a.length}}),t}},Dn=(e,t)=>t.map(t=>({id:D(`sync:tabs`,t.kind),layer:`sync:tabs`,kind:`bug`,severity:`high`,confidence:.97,impactScore:Math.round(E(`high`)+24),title:t.kind===`logout_desync`?`Multi-tab auth desync: logout in Tab A left Tab B showing authenticated session`:`Multi-tab IndexedDB deadlock: Tab B upgrade blocked because Tab A lacks onversionchange`,attribution:`sync:tabs ${t.kind}`,detail:t.detail,fixHint:t.fixHint,verifySpec:{url:e,layer:`sync:tabs`,checkId:t.kind}})),N=[Pt,Gt,it,Ze,rt,an,Mt,zt,Bt,Kt,qt,Yt,$t,et,En,It,wn,Rt,{id:`sync:tabs`,kind:`bug`,needs:[`dom`,`multipage`],exclusive:[`storage`],run:async e=>{if(!e.actors)return[];let t=[],n=await e.actors.spawn({sameContext:!0});try{await n.page.goto(e.url,{waitUntil:`domcontentloaded`,timeout:12e3}),await n.page.waitForTimeout(300);let r=await e.page.evaluate(async()=>{if(typeof indexedDB>`u`||typeof indexedDB.databases!=`function`)return null;try{let e=(await indexedDB.databases()).find(e=>e.name&&e.version);return e?{name:e.name,version:e.version}:null}catch{return null}}).catch(()=>null);r&&(e.trace?.emit(`sync:idb_probe`,r),await n.page.evaluate(({name:e,version:t})=>new Promise(n=>{let r=!1,i=e=>{r||(r=!0,n(e))},a=setTimeout(()=>i(!0),700);try{let n=indexedDB.open(e,t+1);n.onblocked=()=>{clearTimeout(a),i(!0)},n.onsuccess=()=>{clearTimeout(a);try{n.result.close()}catch{}i(!1)},n.onerror=()=>{clearTimeout(a),i(!1)}}catch{clearTimeout(a),i(!1)}}),r).catch(()=>!1)&&t.push({kind:`idb_version_blocked`,detail:`Opening IndexedDB "${r.name}" at v${r.version+1} in Tab B fired onblocked because Tab A held v${r.version} open without closing on onversionchange.`,fixHint:`Add db.onversionchange = () => db.close() on "${r.name}" so multi-tab schema upgrades never deadlock.`}));let i=await e.page.evaluate(()=>{let e=e=>{let t=getComputedStyle(e);if(t.display===`none`||t.visibility===`hidden`)return!1;let n=e.getBoundingClientRect();return n.width>0&&n.height>0},t=document.querySelector(`[data-logout], button[data-testid*='logout' i]`),n=Array.from(document.querySelectorAll(`button, a`)).find(t=>e(t)&&/\b(sign\s*out|log\s*out|logout)\b/i.test(t.textContent??``)),r=t??n;if(!r)return null;if(r.id)return`#${r.id}`;let i=r.getAttribute(`data-testid`);return i?`[data-testid="${i}"]`:t?`[data-logout]`:null}).catch(()=>null);if(i){let r=e=>e.evaluate(()=>{let e=document.querySelector(`[data-auth-state]`);if(e)return e.getAttribute(`data-auth-state`);let t=(document.body?.innerText??``).toLowerCase();return/\bsigned\s+in\b|\blogged\s+in\b/.test(t)?`authed`:/\bsigned\s+out\b|\blogged\s+out\b/.test(t)?`logged-out`:null}).catch(()=>null),a=await r(n.page);e.trace?.emit(`sync:logout_tab_a`,{selector:i}),await e.page.locator(i).first().click({timeout:1500}).catch(()=>{}),await e.page.waitForTimeout(250);let o=await r(e.page),s=await r(n.page);a===`authed`&&o===`logged-out`&&s===`authed`&&t.push({kind:`logout_desync`,detail:`Logging out in Tab A transitioned Tab A to logged-out, but Tab B stayed in data-auth-state="authed" with no cross-tab BroadcastChannel/storage sync.`,fixHint:`Broadcast logout events via BroadcastChannel or window.addEventListener('storage') so all open tabs clear authenticated UI immediately.`})}}finally{await n.close()}return Dn(e.url,t)}},Ht,vn,hn,me],On={fast:[`cdp:coverage`,`net:hygiene`,`ui:matrix`,`a11y:wcag`,`sec:hygiene`,`spec:spock`,`static:semguard`],deep:N.map(e=>e.id),all:N.map(e=>e.id),perf:[`cdp:coverage`,`net:hygiene`,`perf:frames`,`perf:inp`,`perf:boot`,`perf:renders`,`perf:trace`,`perf:wire`],bugs:[`ui:matrix`,`a11y:wcag`,`sec:hygiene`,`sec:taint`,`agent:webmcp`,`mem:leaks`,`chaos:stream`,`chaos:race`,`state:roundtrip`,`meta:symmetry`,`dst:clock`,`sync:tabs`,`spec:spock`,`static:semguard`,`mutate:diff`],a11y:[`a11y:wcag`,`ui:matrix`],chaos:[`chaos:race`,`chaos:stream`],agent:[`agent:webmcp`,`sec:taint`],frontier:[`state:roundtrip`,`dst:clock`,`sync:tabs`,`meta:symmetry`],mutate:[`mutate:diff`]},P=async e=>{let n=l.join(e,`.scout`,`layers`);if(!t(n))return[];let r=[];for(let e of i(n))if(e.endsWith(`.mjs`)||e.endsWith(`.js`)||e.endsWith(`.ts`))try{let t=await import(d(l.join(n,e)).href),i=t.default??t.layer;i&&typeof i.id==`string`&&typeof i.run==`function`&&r.push(i)}catch{}return r},F=(e,t,n)=>{if(n&&n.length>0){let t=new Set(n);return e.filter(e=>t.has(e.id))}let r=On[t??`fast`]??On.fast,i=new Set(r);return e.filter(e=>i.has(e.id)||!N.some(t=>t.id===e.id))},I=e=>{let t=[],n=[],r=[];return e.on(`response`,async n=>{try{let r=n.request(),i=n.headers(),a=r.frame(),o=a!==e.mainFrame(),s=r.timing?r.timing():null,c=s&&s.responseEnd>0&&s.requestStart>=0?Math.max(0,Math.round(s.responseEnd-s.requestStart)):0,l=Number(i[`content-length`]??0),u=l>0?l:0,d=u;if(u===0&&n.status()===200&&/(javascript|json|text|svg|html|css)/i.test(i[`content-type`]??``)){let e=await n.body().catch(()=>null);e&&(d=e.byteLength)}let f=r.redirectedFrom?r.redirectedFrom()?.url()??null:null;t.push({url:n.url(),method:r.method(),status:n.status(),resourceType:r.resourceType(),frameUrl:a?a.url():``,isSubframe:o,contentType:i[`content-type`]??``,contentEncoding:i[`content-encoding`]??``,cacheControl:i[`cache-control`]??``,csp:i[`content-security-policy`]??``,transferBytes:u||d,decodedBytes:d||u,durationMs:c,timestampMs:Date.now(),redirectedFrom:f})}catch{}}),e.on(`console`,e=>{let t=e.location?e.location():{url:``,lineNumber:0,columnNumber:0};n.push({type:e.type(),text:e.text(),url:t.url??``,lineNumber:t.lineNumber??0,columnNumber:t.columnNumber??0})}),e.on(`pageerror`,e=>{r.push(e instanceof Error?e.message:String(e))}),{networkLog:t,consoleLog:n,pageErrors:r,wsEvents:[]}},kn=(e,t)=>{if(!t)return[];let n=[];for(let r of t.bottlenecks??[]){let t=r.severity===`high`?`high`:`medium`,i=String(r.detail??``),a=i.match(/((?:https?:\/\/|\/)[^\s()]+)/),o=a?a[1]:r.kind;n.push({id:D(`core:perf`,`${r.kind}:${i.slice(0,60)}`),layer:`core:perf`,kind:`perf`,severity:t,confidence:.94,impactScore:Math.round(E(t)+Math.min(40,Number(r.impactMs??0)/10)),title:`${r.kind}: ${i}`,attribution:o,detail:i,...typeof r.impactMs==`number`?{metric:{name:r.kind,value:r.impactMs,unit:`ms`}}:{},verifySpec:{url:e,layer:`core:perf`,checkId:`${r.kind}:${i.slice(0,60)}`}})}return n},An=(e,t)=>{let n=[];for(let r of t?.checks??[]){if(r.ok)continue;let t=r.severity===`critical`?`critical`:r.severity===`high`?`high`:`medium`;n.push({id:D(`core:invariants`,r.id),layer:`core:invariants`,kind:`bug`,severity:t,confidence:.97,impactScore:E(t)+20,title:`[${r.id}] ${r.title}`,attribution:r.id,detail:r.detail||`expected ${r.expected}, got ${r.actual}`,verifySpec:{url:e,layer:`core:invariants`,checkId:r.id}})}return n},L=async(e,t,n)=>{let r=[...n],i=[];for(let n of e){let e=n.needs.filter(e=>!t.capabilities.has(e));if(e.length>0){i.push({id:n.id,status:`skipped`,reason:`needs ${e.join(`, `)}`,durationMs:0,findingsCount:0});continue}let a=Date.now();try{let e=await n.run(t);r.push(...e),i.push({id:n.id,status:`ok`,durationMs:Date.now()-a,findingsCount:e.length})}catch(e){i.push({id:n.id,status:`error`,reason:e instanceof Error?e.message:String(e),durationMs:Date.now()-a,findingsCount:0})}}let a=r;for(let n of e)n.postProcess&&(n.needs.some(e=>!t.capabilities.has(e))||(a=await n.postProcess(a,t).catch(()=>a)));let o=a.some(e=>e.layer===`net:hygiene`&&e.verifySpec?.checkId.startsWith(`polling-storm:`))?a.filter(e=>e.layer!==`core:invariants`||e.verifySpec?.checkId!==`no_duplicate_fetches`):a,s=new Map;for(let e of o){let t=s.get(e.id);(!t||e.impactScore>t.impactScore)&&s.set(e.id,e)}return{findings:Array.from(s.values()).sort((e,t)=>t.impactScore-e.impactScore),timings:i}},jn=(e,t)=>{let r=l.join(e,`.scout`,`findings`);n(r,{recursive:!0});for(let e of t.findings)s(l.join(r,`${e.id}.json`),JSON.stringify(e,null,2)+`
`);let i=l.join(e,`.scout`,`last-sweep.json`);return s(i,JSON.stringify(t,null,2)+`
`),i},Mn=(e,n)=>{let i=t(n)?n:l.join(e,`.scout`,`findings`,`${n.replace(/\.json$/,``)}.json`);return t(i)?JSON.parse(r(i,`utf8`)):null},Nn=e=>{let t=[];t.push(`scout sweep ${e.url} (${e.durationMs}ms) — ${e.summary.total} findings (${e.summary.bugs} bugs, ${e.summary.perf} perf)`);let n=e.layers.map(e=>`${e.id}:${e.status===`ok`?`${e.findingsCount}/${e.durationMs}ms`:e.status}`).join(`  `);if(t.push(`layers: ${n}`),e.findings.length===0)return t.push(`PASS — 0 findings across all active layers.`),t.join(`
`);t.push(``);for(let n of e.findings.slice(0,12))t.push(`[${n.severity.toUpperCase()}/${n.kind}] ${n.id} (${n.layer}, score=${n.impactScore}) ${n.title}`),t.push(`  where: ${n.attribution}`),t.push(`  why:   ${n.detail}`),n.fixHint&&t.push(`  fix:   ${n.fixHint}`),t.push(`  check: scout verify ${n.id}`);return e.findings.length>12&&t.push(`... +${e.findings.length-12} more in .scout/last-sweep.json`),t.join(`
`)},R=process.argv.slice(2),z=R[0],B=()=>{console.log(`scout — web app state-machine & browser bug verifier (${N.length} built-in layers)

Core Commands:
  scout sweep <url> [--pack fast|deep|all|perf|bugs|a11y|chaos|agent|frontier|mutate] [--layers id1,id2] [--seed str] [--capsule out.json] [--inject] [--agent] [--json]
  scout verify <finding-id-or-json> [--inject] [--json]
  scout diff-live <prod-url> <preview-url> [--pack fast|deep|a11y|bugs] [--layers id1,id2] [--inject] [--json]
  scout ab <url-a> <url-b> [--pairs 2] [--pack perf|fast|deep] [--layers id1,id2] [--inject] [--json]
  scout ratchet <finding-id-or-json> --before <path> --after <path> [--json]
  scout mcp

Additional Commands:
  scout replay <capsule.json> [--inject] [--json]
  scout selftest <url> [--inject] [--json]
  scout hunt <preview-url> [--inject] [--auto] [--steps N] [--json]
  scout diff <baseline-url> <candidate-url> [--inject] [--auto] [--json]
  scout conform <preview-url> [--spec File.tla] [--config File.cfg] [--json]
  scout bench <url> [--vs <baseline-url>] [--runs 3] [--json]
  scout onboard <url> [--report /api/scout/report] [--pack fast|deep|perf|bugs] [--json]

Env auth (avoids secrets in argv / ps):
  SCOUT_CF_ACCESS_TOKEN              Sent as cf-access-token header
  CF_ACCESS_CLIENT_ID / _SECRET      Sent as CF-Access-Client-Id / CF-Access-Client-Secret
  --header-env "Name: VAR"           Read any header value from an environment variable
  --cdp http://127.0.0.1:9222        Reuse an existing logged-in browser session
  --storage-state auth.json          Load Playwright cookies/localStorage state

Examples:
  scout sweep https://your-site.com --inject --agent
  scout verify <finding-id>
  scout diff-live https://prod.example.com https://pr-42.example.com --inject --agent
  scout mcp`)};if(z===`mcp`)await ye(u(import.meta.url)),process.exit(0);else if(z===`ratchet`){let e=R.slice(1).find((e,t,n)=>!e.startsWith(`-`)&&![`--before`,`--after`].includes(n[t-1]??``)),t=R.indexOf(`--before`),n=R.indexOf(`--after`),r=t>=0?R[t+1]:null,i=n>=0?R[n+1]:null;e&&r&&i||(B(),process.exit(2));let a=Mn(process.cwd(),e);a||(console.error(`scout ratchet error: finding receipt not found: ${e}`),process.exit(2));let o=Ae({cwd:process.cwd(),finding:a,beforePath:l.resolve(r),afterPath:l.resolve(i)});R.includes(`--json`)?console.log(JSON.stringify(o,null,2)):(console.log(`\nscout ratchet ${a.id} — ${o.admitted?`ADMITTED`:`REJECTED`}`),console.log(`  guard:  ${o.guard.id} (${o.guard.kind})`),console.log(`  gate:   before=${o.beforeHits} hit(s)  after=${o.afterHits} hit(s)`),console.log(`  result: ${o.reason}\n`)),process.exit(+!o.admitted)}else z&&z!==`-h`&&z!==`--help`||(B(),process.exit(0));var V=R.includes(`--json`),Pn=R.includes(`--agent`),H=R.includes(`--no-receipts`),Fn=R.includes(`--auto`),In=R.includes(`--inject`),Ln=R.includes(`--mutations`),U={};process.env.SCOUT_CF_ACCESS_TOKEN&&(U[`cf-access-token`]=process.env.SCOUT_CF_ACCESS_TOKEN),process.env.CF_ACCESS_CLIENT_ID&&process.env.CF_ACCESS_CLIENT_SECRET&&(U[`CF-Access-Client-Id`]=process.env.CF_ACCESS_CLIENT_ID,U[`CF-Access-Client-Secret`]=process.env.CF_ACCESS_CLIENT_SECRET);var W=null,Rn=null,G=null,zn=null,K=null,q=null,Bn=null,Vn=null,J=null,Hn=3,Un=2,Y=null,X=null,Wn=null,Gn=null,Kn=null,qn=null,Jn=null,Yn=null,Xn=null,Zn=`HEAD~1`,Qn=`scout-v1`,$n=null,er=`/api/scout/report`,Z=[];for(let e=0;e<R.length;e++){let t=R[e];if(t===`--header`||t===`-H`){let t=R[++e]??``,n=t.indexOf(`:`);n>0&&(U[t.slice(0,n).trim()]=t.slice(n+1).trim())}else if(t===`--header-env`){let t=R[++e]??``,n=t.indexOf(`:`);if(n>0){let e=t.slice(0,n).trim(),r=t.slice(n+1).trim(),i=process.env[r];i&&(U[e]=i)}}else if(t===`--spec`)W=R[++e]??null;else if(t===`--config`)Rn=R[++e]??null;else if(t===`--record`)G=R[++e]??null;else if(t===`--storage-state`)zn=R[++e]??null;else if(t===`--cdp`)K=R[++e]??null;else if(t===`--steps`){let t=Number(R[++e]);Number.isFinite(t)&&t>0&&(q=Math.floor(t))}else if(t===`--viewport`)Bn=R[++e]??null;else if(t===`--throttle`)Vn=R[++e]??null;else if(t===`--vs`)J=R[++e]??null;else if(t===`--runs`){let t=Number(R[++e]);Number.isFinite(t)&&t>0&&(Hn=Math.min(10,Math.floor(t)))}else if(t===`--pairs`){let t=Number(R[++e]);Number.isFinite(t)&&t>0&&(Un=Math.min(6,Math.floor(t)))}else if(t===`--pack`)Y=R[++e]??null;else if(t===`--layers`)X=(R[++e]??``).split(`,`).map(e=>e.trim()).filter(Boolean);else if(t===`--spock`)Wn=R[++e]??null;else if(t===`--spock-model`)Gn=R[++e]??null;else if(t===`--spock-map`)Kn=R[++e]??null;else if(t===`--semguard`){let t=R[e+1];qn=t&&!t.startsWith(`-`)?R[++e]:process.cwd()}else if(t===`--mutate`){let t=R[e+1];Jn=t&&!t.startsWith(`-`)?R[++e]:process.cwd()}else t===`--mutate-test`?Yn=R[++e]??null:t===`--mutate-file`?Xn=R[++e]??null:t===`--mutate-base`?Zn=R[++e]??`HEAD~1`:t===`--before`||t===`--after`?R[++e]:t===`--seed`?Qn=R[++e]??`scout-v1`:t===`--capsule`?$n=R[++e]??null:t===`--report`?er=R[++e]??`/api/scout/report`:t.startsWith(`-`)||Z.push(t)}var tr=async()=>{let e=await import(process.env.SCOUT_PLAYWRIGHT_PATH??`playwright`);return e.default??e},nr=async e=>{let t=await e(`diag_actions`,{}),n=Array.isArray(t.actions)?t.actions:[],r=[];for(let e of n){let t=Array.isArray(e.examples)&&e.examples.length>0?e.examples:[{}];for(let n of t.slice(0,2)){let t=Object.keys(n).length>0?`${e.name}(${Object.values(n).join(`,`)})`:e.name;r.push({kind:`action`,name:e.name,params:n,label:t})}}return q?r.slice(0,q):r},rr={slow3g:{offline:!1,latency:400,downloadThroughput:64e3,uploadThroughput:64e3},fast3g:{offline:!1,latency:150,downloadThroughput:209715.2,uploadThroughput:96e3},"4g":{offline:!1,latency:40,downloadThroughput:1310720,uploadThroughput:393216}},ir=async(e,t)=>{if(!t)return;let n=String(t).split(`,`).map(e=>e.trim()).filter(Boolean),r=null,i=null;for(let e of n){let[t,n]=e.split(`=`).map(e=>e.trim().toLowerCase());if(t===`cpu`){let e=Number(n);Number.isFinite(e)&&e>=1&&(r=e)}else t===`net`&&rr[n]&&(i=rr[n])}if(!r&&!i)return;let a=await e.context().newCDPSession(e);r&&await a.send(`Emulation.setCPUThrottlingRate`,{rate:r}),i&&await a.send(`Network.emulateNetworkConditions`,i)},Q=async(t,r,i=null,o=!1,s=!1,u=null)=>{let d=new URL(r),f=i?l.join(c.tmpdir(),`scout-rec-${Date.now()}-${Math.random().toString(16).slice(2)}`):null;f&&n(f,{recursive:!0});let p=o?t.contexts()[0]:null,m=(()=>{let e=/^(\d+)x(\d+)$/i.exec(String(Bn||``).trim());return e?{width:Number(e[1]),height:Number(e[2])}:{width:1280,height:840}})(),h=d.hostname===`127.0.0.1`||d.hostname===`localhost`,g=Object.keys(U).length>0,_=p??await t.newContext({viewport:m,...zn?{storageState:zn}:{},...f?{recordVideo:{dir:f,size:m}}:{}}),v=!p;v&&g&&await _.route(`**/*`,async e=>{let t=e.request();try{if(new URL(t.url()).origin===d.origin){await e.continue({headers:{...t.headers(),...U}});return}}catch{}await e.continue()});let y=In?lt({appName:d.hostname,previewRef:d.hostname,allowMutations:Ln||h}):null,b=s&&!y?ct():null;v&&(b&&await _.addInitScript(b),y&&await _.addInitScript(y));let x=await _.newPage();v||(b&&await x.addInitScript(b),y&&await x.addInitScript(y)),!v&&g&&await x.route(`**/*`,async e=>{let t=e.request();try{if(new URL(t.url()).origin===d.origin){await e.continue({headers:{...t.headers(),...U}});return}}catch{}await e.continue()}),await ir(x,Vn);let S=null;u&&(S=await x.context().newCDPSession(x).catch(()=>null),await u({page:x,cdp:S}));let C=async()=>{await x.waitForFunction(()=>!!(window.__SCOUT__&&typeof window.__SCOUT__.callTool==`function`),{timeout:15e3})};await x.goto(r,{waitUntil:`domcontentloaded`,timeout:25e3}),await x.waitForLoadState(`load`,{timeout:1e4}).catch(()=>{}),await x.waitForTimeout(700);let w=new URL(x.url());if(w.hostname!==d.hostname&&/sso|login|auth|access|okta|idp/i.test(w.hostname+w.pathname))throw v?await _.close():await x.close(),Error(`AUTH_REDIRECT: ${r} redirected to ${w.origin}${w.pathname}. Set SCOUT_CF_ACCESS_TOKEN="$(cloudflared access token --app ${d.origin})", pass --storage-state <auth.json>, or attach via --cdp <http://127.0.0.1:9222>.`);return await C(),{context:_,page:x,cdp:S,callTool:async(e,t={})=>{try{let n=await x.evaluate(async({toolName:e,toolInput:t})=>window.__SCOUT__.callTool(e,t),{toolName:e,toolInput:t});return e===`diag_action`&&t?.name===`navigate`&&(await x.waitForLoadState(`domcontentloaded`,{timeout:6e3}).catch(()=>{}),await x.waitForTimeout(400),await C()),n}catch(n){let r=n instanceof Error?n.message:String(n);if(r.includes(`Execution context was destroyed`)||r.includes(`navigation`))return await x.waitForLoadState(`domcontentloaded`,{timeout:6e3}).catch(()=>{}),await x.waitForTimeout(400),await C(),e===`diag_action`?{navigated:!0,url:x.url()}:x.evaluate(async({toolName:e,toolInput:t})=>window.__SCOUT__.callTool(e,t),{toolName:e,toolInput:t});throw n}},finish:async()=>{let t=i&&v?x.video():null;if(v?await _.close():await x.close(),t&&i){let r=await t.path();n(l.dirname(l.resolve(i)),{recursive:!0}),e(r,i),f&&a(f,{recursive:!0,force:!0})}}}},ar=()=>{let e=l.join(c.homedir(),`Library`,`Caches`,`ms-playwright`);if(t(e)){let n=i(e).filter(e=>e.startsWith(`chromium_headless_shell-`)).sort().reverse();for(let r of n)for(let n of[`chrome-headless-shell-mac-arm64`,`chrome-headless-shell-mac-x64`,`chrome-linux`]){let i=l.join(e,r,n,`chrome-headless-shell`);if(t(i))return i}}let n=`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`;return t(n)?n:null},$=await(async()=>{let{chromium:e}=await tr();if(K)return e.connectOverCDP(K);try{return await e.launch()}catch(t){let n=ar();if(n)return e.launch({executablePath:n});throw t}})();try{if(z===`hunt`){let e=Z[1];e||(B(),process.exit(2));let t=await Q($,e,G,!!K),{callTool:n}=t,r=await n(`diag_actions`,{}),i=new Set((r.actions??[]).map(e=>e.name)),a=await ne(n,{steps:!Fn&&i.has(`apply_coupon`)&&i.has(`select_filter`)&&i.has(`submit_checkout`)?T():await nr(n)});if(await t.finish(),V)console.log(JSON.stringify(a,null,2));else if(console.log(`\nscout hunt  ${e}`),console.log(`  states: ${a.uniqueStates}  transitions: ${a.stepsExecuted}  faults: ${a.faultsInjected}  time: ${a.durationMs}ms\n`),a.findings.length===0)console.log(`  PASS — 0 invariant failures.`);else{console.log(`  FAIL — ${a.findings.length} unique invariant failure(s) shrunk:\n`);for(let e of a.findings)console.log(`  • [${e.severity.toUpperCase()}] ${e.invariantId}  (${e.rawStepCount} steps -> ${e.shrunkStepCount} minimal, ${e.shrinkAttempts} shrink replays)`),console.log(`    ${e.detail}`),console.log(`    repro: ${e.minimalSteps.map(e=>e.label).join(` -> `)}\n`)}process.exitCode=+(a.findings.length>0)}else if(z===`diff`){let e=Z[1],t=Z[2];e&&t||(B(),process.exit(2));let[n,r]=await Promise.all([Q($,e,null,!!K),Q($,t,G,!!K)]),i=await r.callTool(`diag_actions`,{}),a=new Set((i.actions??[]).map(e=>e.name)),o=!Fn&&a.has(`apply_coupon`)&&a.has(`select_filter`)&&a.has(`submit_checkout`)?T().filter(e=>e.kind!==`fault`):await nr(r.callTool),s=await re(n.callTool,r.callTool,o);if(await n.finish(),await r.finish(),V)console.log(JSON.stringify(s,null,2));else{console.log(`
scout diff`),console.log(`  main: ${e}`),console.log(`  pr:   ${t}`),console.log(`  steps: ${s.stepsRun}  diverged: ${s.divergedCount}  time: ${s.durationMs}ms\n`);for(let e of s.steps){let t=e.matched?`MATCH   `:`DIVERGED`;if(console.log(`  ${String(e.stepIndex).padStart(2,`0`)}. [${t}] ${e.label}`),!e.matched)for(let t of e.diffs.slice(0,3))console.log(`       ${t.path}: main=${JSON.stringify(t.baseline)}  pr=${JSON.stringify(t.candidate)}`)}s.shrunkDivergenceSteps.length>0&&(console.log(`\n  Shrunk minimal divergence (${s.rawStepsToDivergence} steps -> ${s.shrunkDivergenceSteps.length} step):`),console.log(`    ${s.shrunkDivergenceSteps.map(e=>e.label).join(` -> `)}\n`))}process.exitCode=+(s.divergedCount>0)}else if(z===`conform`){let e=Z[1];e||(B(),process.exit(2));let t=Ot;if(W){let e=r(W,`utf8`),n=l.basename(W,l.extname(W)),i=Rn??W.replace(/\.tla$/i,`.cfg`),a=r(i,`utf8`);t={...Ot,root:n,modules:{[n]:e},config:a,brokenConfigs:[]}}let n=await Q($,e,G,!!K),{callTool:i}=n,a=await bt(i,t,Dt),o=t.brokenConfigs&&t.brokenConfigs.length>0?await xt(i,t):{durationMs:0,cases:[]};if(await n.finish(),V)console.log(JSON.stringify({conform:a,guided:o},null,2));else{if(console.log(`\nscout conform  ${e}`),console.log(`  spec: ${t.root}.tla (${a.modelCheck.status}, ${a.modelCheck.distinct} distinct states in ${a.modelCheck.durationMs}ms)`),console.log(`  trace: ${a.status.toUpperCase()}  matched: ${a.matched}/${a.observationsCount}  time: ${a.durationMs}ms\n`),a.status===`conforms`)console.log(`  PASS — live trace conforms to TLA+ spec under faults & concurrency.`);else{console.log(`  FAIL — line ${a.failingLine??`?`}: ${a.message??a.status}`);for(let e of a.nearest.slice(0,2)){let t=e.differs.map(e=>`${e.var} is ${JSON.stringify(e.expected)} in spec, ${JSON.stringify(e.observed)} in live trace`).join(`; `);console.log(`    nearest ${e.action??`step`}: ${t}`)}a.shrunkSteps.length>0&&console.log(`    shrunk (${a.rawSteps} -> ${a.shrunkSteps.length} step(s), ${a.shrinkAttempts} shrink replays): ${a.shrunkSteps.map(e=>e.label).join(` -> `)}`)}if(o.cases.length>0){console.log(`\n  spec-guided replay (${o.cases.length} adversarial TLA+ counterexamples, ${o.durationMs}ms):`);for(let e of o.cases){let t=e.reproducedBug?`REPRODUCED LIVE`:`CONFORMS (SAFE)`;console.log(`    • [${t}] ${e.label}  (${e.replayedSteps.map(e=>e.label).join(` -> `)})`)}}console.log(``)}let s=a.status!==`conforms`||o.cases.some(e=>e.reproducedBug);process.exitCode=+!!s}else if(z===`bench`){let e=Z[1];e||(B(),process.exit(2));let t=e=>{let t=e.filter(e=>typeof e==`number`&&Number.isFinite(e)).sort((e,t)=>e-t);if(!t.length)return 0;let n=Math.floor(t.length/2);return t.length%2==1?t[n]:Number(((t[n-1]+t[n])/2).toFixed(2))},n=async e=>{let n=[],r=q??4;for(let t=0;t<Hn;t++){let t=await Q($,e,null,!!K,!0);await t.page.waitForTimeout(900);let i=await t.page.evaluate(()=>document.getElementsByTagName(`*`).length),a=((await t.callTool(`diag_actions`,{}).catch(()=>({actions:[]}))).actions??[]).slice(0,r),o=[];for(let e of a){await t.page.evaluate(()=>{window.__SCOUT_PERF__&&window.__SCOUT_PERF__.markInput()});let n=Date.now();await t.callTool(`diag_action`,{name:e.name,params:e.examples&&e.examples[0]||{}}).catch(()=>{}),await t.page.evaluate(()=>new Promise(e=>requestAnimationFrame(()=>requestAnimationFrame(e))));let r=Date.now()-n;o.push({action:e.name,ms:r})}await t.page.waitForTimeout(250);let s=await t.page.evaluate(()=>window.__SCOUT_PERF__?window.__SCOUT_PERF__.snapshot():null),c=await t.callTool(`diag_invariants`,{}).catch(()=>({failingCount:0,failingIds:[]}));if(await t.finish(),s){let e=o.map(e=>e.ms).sort((e,t)=>e-t),t=e.length?e[Math.min(e.length-1,Math.floor(e.length*.95))]:0;n.push({...s,p95ActionMs:s.p95ActionMs||t,measuredActions:o,domGrowth:Math.max(0,s.domNodes-i),invariantFailures:c.failingCount??0,failingIds:c.failingIds??[]})}}let i=n[n.length-1]??{};return{url:e,runs:n.length,throttle:Vn??`none`,ttfbMs:Math.round(t(n.map(e=>e.ttfbMs))),fcpMs:n.some(e=>e.fcpMs!==null)?Math.round(t(n.map(e=>e.fcpMs))):null,loadMs:Math.round(t(n.map(e=>e.loadMs))),maxFrameMs:Math.round(t(n.map(e=>e.maxFrameMs))),maxBlockingMs:Math.round(t(n.map(e=>e.maxBlockingMs))),longFrameCount:Math.round(t(n.map(e=>e.longFrameCount))),p95ActionMs:Math.round(t(n.map(e=>e.p95ActionMs))),cls:Number(t(n.map(e=>e.cls)).toFixed(4)),bootRequests:Math.round(t(n.map(e=>e.bootRequests))),totalTransferKb:Number(t(n.map(e=>e.totalTransferKb)).toFixed(1)),domNodes:Math.round(t(n.map(e=>e.domNodes))),domGrowth:Math.round(t(n.map(e=>e.domGrowth))),iframes:Math.round(t(n.map(e=>e.iframes))),heapMb:n.some(e=>e.heapMb!==null)?Number(t(n.map(e=>e.heapMb)).toFixed(1)):null,invariantFailures:Math.max(...n.map(e=>e.invariantFailures),0),bottlenecks:i.bottlenecks??[],longFrames:(i.longFrames??[]).slice(0,4),slowestResources:(i.slowestResources??[]).slice(0,5),largestResources:(i.largestResources??[]).slice(0,5),serialWaterfalls:i.serialWaterfalls??[]}},r=await n(e),i=J?await n(J):null,a=[];if(i&&(r.maxBlockingMs>Math.max(i.maxBlockingMs*1.2+30,80)&&a.push(`maxBlockingMs ${i.maxBlockingMs}ms -> ${r.maxBlockingMs}ms`),r.p95ActionMs>Math.max(i.p95ActionMs*1.2+30,120)&&a.push(`p95ActionMs ${i.p95ActionMs}ms -> ${r.p95ActionMs}ms`),r.cls>i.cls+.05&&a.push(`cls ${i.cls} -> ${r.cls}`),r.bootRequests>i.bootRequests+2&&a.push(`bootRequests ${i.bootRequests} -> ${r.bootRequests}`),r.totalTransferKb>i.totalTransferKb+100&&a.push(`totalTransferKb ${i.totalTransferKb}KB -> ${r.totalTransferKb}KB`)),V)console.log(JSON.stringify({candidate:r,baseline:i,regressions:a},null,2));else{if(console.log(`\nscout bench  ${e}  (${r.runs} run median, throttle=${r.throttle})`),console.log(`  load: ${r.loadMs}ms  ttfb: ${r.ttfbMs}ms  fcp: ${r.fcpMs??`-`}ms  cls: ${r.cls}`),console.log(`  main-thread: maxFrame=${r.maxFrameMs}ms  maxBlocking=${r.maxBlockingMs}ms  longFrames=${r.longFrameCount}`),console.log(`  interactions: p95=${r.p95ActionMs}ms  invariants=${r.invariantFailures===0?`PASS`:`${r.invariantFailures} FAIL`}`),console.log(`  network & dom: requests=${r.bootRequests}  transfer=${r.totalTransferKb}KB  dom=${r.domNodes} (+${r.domGrowth})  iframes=${r.iframes}${r.heapMb===null?``:`  heap=${r.heapMb}MB`}`),r.bottlenecks.length>0){console.log(`
  Top bottlenecks:`);for(let e of r.bottlenecks.slice(0,5))console.log(`    • [${e.severity.toUpperCase()}] ${e.kind}: ${e.detail}`)}if(r.slowestResources.length>0){console.log(`
  Slowest resources:`);for(let e of r.slowestResources.slice(0,5))console.log(`    • ${String(e.durationMs).padStart(4,` `)}ms  ${String(e.transferKb).padStart(6,` `)}KB  [${e.type}] ${e.url}`)}if(i){let e=(e,t,n=``)=>{let r=Number((t-e).toFixed(2));return`${e}${n} -> ${t}${n} (${r>=0?`+`:``}${r}${n})`};console.log(`\n  vs baseline (${J}):`),console.log(`    load:         ${e(i.loadMs,r.loadMs,`ms`)}`),console.log(`    maxBlocking:  ${e(i.maxBlockingMs,r.maxBlockingMs,`ms`)}`),console.log(`    p95Action:    ${e(i.p95ActionMs,r.p95ActionMs,`ms`)}`),console.log(`    cls:          ${e(i.cls,r.cls)}`),console.log(`    requests:     ${e(i.bootRequests,r.bootRequests)}`),console.log(`    transfer:     ${e(i.totalTransferKb,r.totalTransferKb,`KB`)}`),console.log(`    domNodes:     ${e(i.domNodes,r.domNodes)}`),console.log(a.length===0?`
  PASS — 0 speed regressions.`:`\n  FAIL — ${a.length} speed regression(s): ${a.join(`, `)}`)}console.log(``)}process.exitCode=+(a.length>0||r.invariantFailures>0)}else if(z===`sweep`||z===`verify`||z===`onboard`){let e=Z[1],t=null;if(z===`onboard`&&(e||(B(),process.exit(2)),!Y&&!X&&(Y=`fast`)),z===`verify`){if(e||(B(),process.exit(2)),t=Mn(process.cwd(),e),!t||!t.verifySpec)throw Error(`Finding receipt not found: ${e}`);if(t.layer===`mutate:diff`&&t.verifySpec.steps?.[0]){let e=Date.now(),n=fe(t.verifySpec.steps[0]),r={id:t.id,url:t.verifySpec.url,layer:`mutate:diff`,status:n.killed?`FIXED`:`STILL_FAIL`,durationMs:Date.now()-e,detail:n.detail};V?console.log(JSON.stringify(r,null,2)):(console.log(`\nscout verify ${t.id} (${r.durationMs}ms) — ${r.status}`),console.log(`  ${n.detail}\n`)),$&&!K&&await $.close(),process.exit(+!n.killed)}e=t.verifySpec.url,X=t.verifySpec.layer&&!t.verifySpec.layer.startsWith(`core:`)?[t.verifySpec.layer]:[]}e||(B(),process.exit(2));let n=Date.now(),r=await P(process.cwd()),i=[...N,...r],a=z===`verify`&&X&&X.length===0?[]:F(i,Y,X),o=null,s=await Q($,e,G,!!K,!0,async({page:e,cdp:t})=>{o=I(e);let n=new Set([`dom`,`fetch`,`network`,`keyboard`,`viewport`]);n.add(`multipage`),n.add(`clock`),n.add(`targets`),t&&n.add(`cdp`);for(let r of a)r.beforeNavigate&&r.needs.every(e=>n.has(e))&&await r.beforeNavigate({page:e,cdp:t,capabilities:n}).catch(()=>{})}),c=qe(s.page,Qn);try{await s.page.waitForTimeout(800);let r=await s.callTool(`diag_actions`,{}).catch(()=>({actions:[]})),i=Array.isArray(r.actions)?r.actions:[],u=await s.callTool(`diag_invariants`,{}).catch(()=>({checks:[]})),d=await s.page.evaluate(()=>window.__SCOUT_PERF__?window.__SCOUT_PERF__.snapshot():null).catch(()=>null),f=[...An(e,u),...kn(e,d)],p=new Set([`dom`,`fetch`,`network`,`keyboard`,`viewport`]);p.add(`multipage`),p.add(`clock`),p.add(`targets`),s.cdp&&p.add(`cdp`);let{findings:m,timings:h}=await L(a,{url:e,page:s.page,cdp:s.cdp,callTool:s.callTool,capabilities:p,networkLog:o?.networkLog??[],wsEvents:o?.wsEvents??[],consoleLog:o?.consoleLog??[],pageErrors:o?.pageErrors??[],spockSpec:Wn?l.resolve(Wn):null,spockModel:Gn,spockMap:Kn?l.resolve(Kn):null,semguardRoot:qn?l.resolve(qn):null,mutateRepo:Jn?l.resolve(Jn):null,mutateTestCmd:Yn,mutateFile:Xn,mutateBase:Zn,...c.fields,discoveredActions:i},f);if(z===`verify`&&t){let r=m.find(e=>e.id===t.id||e.verifySpec?.checkId===t.verifySpec?.checkId),i=!r,a={id:t.id,url:e,layer:t.layer,status:i?`FIXED`:`STILL_FAIL`,durationMs:Date.now()-n,before:t.metric??t.title,after:r?r.metric??r.title:null};V?console.log(JSON.stringify(a,null,2)):(console.log(`\nscout verify ${t.id} (${a.durationMs}ms) — ${a.status}`),r?(console.log(`  still failing: ${r.title}`),console.log(`  where: ${r.attribution}`)):console.log(`  verified cleared: ${t.title}`),console.log(``)),process.exitCode=+!i}else if(z===`onboard`){let t=new URL(e).hostname.split(`.`)[0]||`app`,r=`export default withScout(app, { mode: "prod", appName: ${JSON.stringify(t)}, reportUrl: ${JSON.stringify(er)} })`,i=`app.use("*", scoutMiddleware({ mode: "prod", appName: ${JSON.stringify(t)}, reportUrl: ${JSON.stringify(er)} }))`,a=`npx scout sweep ${e} --pack fast --inject`,o=H?null:jn(process.cwd(),e,m),s={url:e,appName:t,durationMs:Date.now()-n,findingsCount:m.length,highOrCritical:m.filter(e=>e.severity===`critical`||e.severity===`high`).length,receiptsDir:o?.dir??null,snippets:{worker:`import { withScout } from "@acoyfellow/scout/worker"\n${r}`,hono:`import { scoutMiddleware } from "@acoyfellow/scout/worker"\n${i}`,ci:a},findings:m};V?console.log(JSON.stringify(s,null,2)):(console.log(`\nscout onboard ${e} (${s.durationMs}ms)`),console.log(`  baseline sweep: ${m.length} finding(s) (${s.highOrCritical} high/critical)`),o&&console.log(`  receipts: ${o.dir}`),console.log(`
  1-line Cloudflare Worker prod watchdog:`),console.log(`    import { withScout } from "@acoyfellow/scout/worker"`),console.log(`    ${r}`),console.log(`
  1-line Hono prod watchdog:`),console.log(`    import { scoutMiddleware } from "@acoyfellow/scout/worker"`),console.log(`    ${i}`),console.log(`
  Post-deploy CI gate:`),console.log(`    ${a}\n`)),process.exitCode=+(s.highOrCritical>0)}else{let t={url:e,timestamp:new Date().toISOString(),durationMs:Date.now()-n,findings:m,layers:h,summary:{total:m.length,bugs:m.filter(e=>e.kind===`bug`).length,perf:m.filter(e=>e.kind===`perf`).length,critical:m.filter(e=>e.severity===`critical`).length,high:m.filter(e=>e.severity===`high`).length}};H||jn(process.cwd(),t);let r=await Je({cwd:process.cwd(),page:s.page,url:e,seed:Qn,layers:a,trace:c.trace,findings:m,explicitPath:$n,noReceipts:H});V?console.log(JSON.stringify({...t,capsulePath:r},null,2)):(console.log(`
`+Nn(t)+`
`),!Pn&&!H&&t.findings.length>0&&console.log(`Receipts saved to .scout/findings/ (re-check any one with: scout verify <id>)
`),r&&console.log(`Failure capsule saved: ${r} (replay 2x with: scout replay ${r})\n`)),process.exitCode=+!!m.some(e=>e.severity===`critical`||e.severity===`high`)}}finally{await c.cleanupActors(),await s.finish()}}else if(z===`replay`){let e=Z[1];e||(B(),process.exit(2));let t=await P(process.cwd()),n=await Ye({capFile:e,allLayers:[...N,...t],resolveLayers:F,runLayers:L,openPage:(e,t)=>Q($,e,null,!!K,!0,t),attachNetwork:I});V?console.log(JSON.stringify({...n.comparison,durationMs:n.durationMs},null,2)):(console.log(`\nscout replay ${n.capsule.id} (seed=${n.capsule.seed}, ${n.durationMs}ms)`),console.log(`  url:     ${n.capsule.url}`),console.log(`  verdict: ${n.comparison.summary}\n`)),process.exitCode=+!n.comparison.deterministic}else if(z===`ab`){In=!0;let e=Z[1],t=Z[2];e&&t||(B(),process.exit(2));let n=Number.isFinite(Un)&&Un>=1?Math.floor(Un):2,r=await P(process.cwd()),i=F([...N,...r],Y??`perf`,X),a=await Te(e,t,async e=>{let t=Date.now(),n=null,r=await Q($,e,null,!!K,!0,async({page:e,cdp:t})=>{n=I(e);let r=new Set([`dom`,`fetch`,`network`,`keyboard`,`viewport`]);t&&r.add(`cdp`);for(let n of i)n.beforeNavigate&&n.needs.every(e=>r.has(e))&&await n.beforeNavigate({page:e,cdp:t,capabilities:r}).catch(()=>{})});try{await r.page.waitForTimeout(450);let a=new Set([`dom`,`fetch`,`network`,`keyboard`,`viewport`]);r.cdp&&a.add(`cdp`);let{findings:o}=await L(i,{url:e,page:r.page,cdp:r.cdp,callTool:r.callTool,capabilities:a,networkLog:n?.networkLog??[],wsEvents:n?.wsEvents??[],consoleLog:n?.consoleLog??[],pageErrors:n?.pageErrors??[],discoveredActions:[]},[]);return{durationMs:Date.now()-t,findingsCount:o.length}}finally{await r.finish()}},{pairs:n});V?console.log(JSON.stringify(a,null,2)):(console.log(`\nscout ab (${a.schedule.join(` `)}) — verdict=${a.verdict.toUpperCase()} (noisy rounds: ${a.noisyRounds}/${a.samples.length})`),console.log(`  findings: A=${a.findingsCount.medianA} vs B=${a.findingsCount.medianB} (delta=${a.findingsCount.delta}, noiseFloor=${a.findingsCount.noiseFloor}) -> ${a.findingsCount.verdict}`),console.log(`  duration: A=${a.durationMs.medianA}ms vs B=${a.durationMs.medianB}ms (delta=${a.durationMs.delta}ms, noiseFloor=${a.durationMs.noiseFloor}ms) -> ${a.durationMs.verdict}\n`)),process.exitCode=+(a.verdict===`regressed`)}else if(z===`diff-live`){let e=Z[1],t=Z[2];e&&t||(B(),process.exit(2));let n=Date.now(),r=await P(process.cwd()),i=F([...N,...r],Y??`fast`,X),a=async e=>{let t=null,n=await Q($,e,null,!!K,!0,async({page:e,cdp:n})=>{t=I(e);let r=new Set([`dom`,`fetch`,`network`,`keyboard`,`viewport`]);n&&r.add(`cdp`);for(let t of i)t.beforeNavigate&&t.needs.every(e=>r.has(e))&&await t.beforeNavigate({page:e,cdp:n,capabilities:r}).catch(()=>{})});try{await n.page.waitForTimeout(500);let r=new Set([`dom`,`fetch`,`network`,`keyboard`,`viewport`]);n.cdp&&r.add(`cdp`);let{findings:a}=await L(i,{url:e,page:n.page,cdp:n.cdp,callTool:n.callTool,capabilities:r,networkLog:t?.networkLog??[],wsEvents:t?.wsEvents??[],consoleLog:t?.consoleLog??[],pageErrors:t?.pageErrors??[],discoveredActions:[]},[]);return{url:e,findings:a,networkLog:t?.networkLog??[]}}finally{await n.finish()}},o=y(await a(e),await a(e),await a(t),Date.now()-n);console.log(V?JSON.stringify(o,null,2):`
`+b(o)+`
`),process.exitCode=+(o.regressions.length>0||o.newFailedRequests.length>0)}else if(z===`selftest`){let e=Z[1];e||(B(),process.exit(2));let t=null,n=await Q($,e,null,!!K,!0,async({page:e,cdp:n})=>{t=I(e);let r=new Set([`dom`,`fetch`,`network`,`keyboard`,`viewport`]);n&&r.add(`cdp`);for(let t of at)t.layer.beforeNavigate&&await t.layer.beforeNavigate({page:e,cdp:n,capabilities:r}).catch(()=>{})});try{await n.page.waitForTimeout(500);let r=new Set([`dom`,`fetch`,`network`,`keyboard`,`viewport`]);n.cdp&&r.add(`cdp`);let i=await ot({url:e,page:n.page,cdp:n.cdp,callTool:n.callTool,capabilities:r,networkLog:t?.networkLog??[],wsEvents:t?.wsEvents??[],consoleLog:t?.consoleLog??[],pageErrors:t?.pageErrors??[],discoveredActions:[]});console.log(V?JSON.stringify(i,null,2):`
`+st(i)+`
`),process.exitCode=i.sensitiveCount===i.totalProbes?0:1}finally{await n.finish()}}else B(),process.exit(2)}catch(e){let t=e instanceof Error?e.message:String(e);V?console.log(JSON.stringify({error:t},null,2)):console.error(`\nscout error: ${t}\n`),process.exitCode=2}finally{$&&!K&&await $.close()}export{};