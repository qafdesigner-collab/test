/**
 * Sound check (/api/ruffle/sound-check): a page anyone can open on a tablet to see why Flash lessons are silent.
 * Three short tests (web sound, sound like a video, a Flash sound through the real lesson player) and what the
 * sound system did, on one screen that can be sent to support as a screenshot. No login, no personal data.
 */

/** A tiny Flash file whose first frame plays a short tune (440 Hz, then 660 Hz), like a lesson that starts by speaking. */
export const TONE_SWF: Buffer = (() => {
  const rect = (xmax: number, ymax: number) => {
    const n = 16; let bits = n.toString(2).padStart(5, '0');
    for (const v of [0, xmax, 0, ymax]) bits += v.toString(2).padStart(n, '0');
    while (bits.length % 8) bits += '0';
    return Buffer.from(bits.match(/.{8}/g)!.map((x) => parseInt(x, 2)));
  };
  const tag = (code: number, body: Buffer) => {
    if (body.length < 63) { const h = Buffer.alloc(2); h.writeUInt16LE((code << 6) | body.length, 0); return Buffer.concat([h, body]); }
    const h = Buffer.alloc(6); h.writeUInt16LE((code << 6) | 63, 0); h.writeUInt32LE(body.length, 2); return Buffer.concat([h, body]);
  };
  const rate = 22050; const n = Math.round(rate * 1.2); const pcm = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const f = i < n / 2 ? 440 : 660; const fade = Math.min(1, i / 400, (n - i) / 400);
    pcm.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * f) * 9000 * fade), i * 2);
  }
  const ds = Buffer.alloc(7); ds.writeUInt16LE(1, 0); ds[2] = (3 << 4) | (2 << 2) | (1 << 1); ds.writeUInt32LE(n, 3); // PCM, 22 kHz, 16-bit, mono
  const loops = Buffer.from([1, 0, 0x04, 3, 0]); // play it 3 times
  const tags = Buffer.concat([tag(9, Buffer.from([0x43, 0x38, 0xca])), tag(14, Buffer.concat([ds, pcm])), tag(15, loops), tag(1, Buffer.alloc(0)), tag(0, Buffer.alloc(0))]);
  const body = Buffer.concat([rect(8000, 6000), Buffer.from([0, 12, 1, 0]), tags]);
  const out = Buffer.concat([Buffer.from('FWS'), Buffer.from([10]), Buffer.alloc(4), body]); out.writeUInt32LE(out.length, 4);
  return out;
})();

/** Shown inside the player of test 3: what the sound system did, and whether the player really sent sound out. */
export const SOUND_PROBE = `(function(){var S=window.kgSound={level:0,outs:0};var cn=AudioNode.prototype.connect;
AudioNode.prototype.connect=function(d){var r=cn.apply(this,arguments);try{if(d&&d===this.context.destination){var c=this.context;S.outs++;if(!c.__an){c.__an=c.createAnalyser();c.__an.fftSize=1024;var buf=new Float32Array(1024);
setInterval(function(){c.__an.getFloatTimeDomainData(buf);for(var i=0;i<buf.length;i++){var v=Math.abs(buf[i]);if(v>S.level)S.level=v}},40)}cn.call(this,c.__an)}}catch(e){}return r};
/* the lesson player runs in a sandboxed frame: it tells the page what it saw */
setInterval(function(){var K=window.kgAudio;try{parent.postMessage({kgSound:{state:K&&K.shared?K.shared.state:'',rate:K&&K.shared?K.shared.sampleRate:0,engines:K?K.all.length:0,taps:K?K.taps:0,outs:S.outs,level:S.level,log:K?K.log:[]}},'*')}catch(e){}},500)})();`;

export function soundCheckPage(version: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sound check</title>
<style>body{margin:0;font:16px system-ui,sans-serif;background:#eef2ff;color:#1e1b4b}main{max-width:720px;margin:0 auto;padding:16px}
h1{font-size:24px;margin:8px 0}p{margin:6px 0}.card{background:#fff;border-radius:16px;padding:14px;margin:12px 0;box-shadow:0 2px 10px rgba(30,27,75,.08)}
.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}button{font:700 17px system-ui;border:0;border-radius:99px;padding:12px 20px;cursor:pointer}
.go{background:linear-gradient(135deg,#f97316,#ec4899);color:#fff}.yes{background:#dcfce7;color:#166534}.no{background:#fee2e2;color:#991b1b}.sel{outline:3px solid #1e1b4b}
iframe{width:100%;height:260px;border:0;border-radius:12px;background:#1e1b4b}pre{white-space:pre-wrap;font:12px ui-monospace,monospace;background:#0f172a;color:#e2e8f0;border-radius:12px;padding:12px;margin:0}
.muted{color:#64748b;font-size:14px}</style></head><body><main>
<h1>🔊 Sound check</h1><p class="muted">Turn the volume up. Do the three tests, mark what you hear, then send a screenshot of the box at the bottom to support.</p>
<div class="card"><b>1. Web sound</b><p class="muted">Plays a short beep the way games play sound.</p><div class="row"><button class="go" onclick="t1()">▶ Play beep</button>
<button class="yes" data-t="1" data-v="heard">I heard it</button><button class="no" data-t="1" data-v="silent">Nothing</button></div></div>
<div class="card"><b>2. Sound like a video</b><p class="muted">Plays a short beep the way videos play sound.</p><div class="row"><button class="go" onclick="t2()">▶ Play beep</button>
<button class="yes" data-t="2" data-v="heard">I heard it</button><button class="no" data-t="2" data-v="silent">Nothing</button></div></div>
<div class="card"><b>3. Flash lesson</b><p class="muted">A small Flash file in the real lesson player. Press “Tap to start” in the box: it plays a two-note tune three times.</p>
<iframe id="f3" src="/api/ruffle/sound-check-player" title="Flash sound test"></iframe>
<div class="row" style="margin-top:8px"><button class="yes" data-t="3" data-v="heard">I heard it</button><button class="no" data-t="3" data-v="silent">Nothing</button></div></div>
<div class="card"><b>Result (send a screenshot of this)</b><pre id="out">…</pre></div>
</main><script>
var R={1:'-',2:'-',3:'-'},T1='',T2='';
document.querySelectorAll('[data-t]').forEach(function(b){b.onclick=function(){R[b.dataset.t]=b.dataset.v;document.querySelectorAll('[data-t="'+b.dataset.t+'"]').forEach(function(x){x.classList.toggle('sel',x===b)});show()}});
function t1(){try{var A=window.AudioContext||window.webkitAudioContext;var c=new A();var o=c.createOscillator(),g=c.createGain();o.frequency.value=523;g.gain.value=.25;o.connect(g);g.connect(c.destination);
var p=c.resume&&c.resume();o.start();o.stop(c.currentTime+.8);setTimeout(function(){T1=c.state+' @'+c.sampleRate+'Hz';show()},400)}catch(e){T1='error: '+e;show()}}
function t2(){try{var r=22050,n=Math.round(r*.8),b=new ArrayBuffer(44+n*2),v=new DataView(b);function w(o,s){for(var i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i))}
w(0,'RIFF');v.setUint32(4,36+n*2,true);w(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,r,true);v.setUint32(28,r*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,n*2,true);
for(var i=0;i<n;i++)v.setInt16(44+i*2,Math.round(Math.sin(i/r*2*Math.PI*659)*8000*Math.min(1,i/300,(n-i)/300)),true);
var a=new Audio(URL.createObjectURL(new Blob([b],{type:'audio/wav'})));var q=a.play();T2='playing';if(q&&q.then)q.then(function(){T2='played';show()},function(e){T2='refused: '+e;show()})}catch(e){T2='error: '+e}show()}
function ios(){var m=navigator.userAgent.match(/OS (\\d+)_(\\d+)/)||navigator.userAgent.match(/Version\\/(\\d+)\\.(\\d+)/);return m?m[1]+'.'+m[2]:'?'}
var F=null;window.addEventListener('message',function(e){if(e.data&&e.data.kgSound)F=e.data.kgSound});
function show(){var K=F,S=F;
var L=['Knowledge Gate ${version} · Sound check · '+new Date().toISOString().slice(0,16).replace('T',' '),
'Device: '+(/iPad|Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1?'iPad':/iPhone/.test(navigator.userAgent)?'iPhone':'other')+' · Safari/iOS '+ios()+' · touch '+navigator.maxTouchPoints,
'Audio session: '+(navigator.audioSession?navigator.audioSession.type:'not supported (older iOS)'),
'1 Web sound: '+R[1]+'  ('+(T1||'not played')+')','2 Like a video: '+R[2]+'  ('+(T2||'not played')+')',
'3 Flash: '+R[3]+'  engine '+(F&&F.state?F.state+' @'+F.rate+'Hz':'not started')+' · engines '+(F?F.engines:0)+' · taps '+(F?F.taps:0)+' · sound out '+(F?F.outs:0)+' · level '+(F?F.level.toFixed(2):'-'),
'Flash log:'].concat(F?F.log:[]);document.getElementById('out').textContent=L.join('\\n')}
setInterval(show,700);show();
</script></body></html>`;
}
