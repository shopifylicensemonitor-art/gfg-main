/**
 * drawLandscape.ts — the mountain range behind the home page, drawn live on the
 * graphics chip. The ridges roll like a swell, scrolling carries you along
 * them (both ways), and `day` takes it from night to sunrise.
 */
const COLUMNS = 640;
const LAYERS = 6;

const VERTEX = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';

const FRAGMENT = `
precision highp float;
uniform vec2 size; uniform float time, travel, day; uniform vec2 pointer; uniform sampler2D range;
#define COLUMNS ${COLUMNS}.
#define LAYERS ${LAYERS}.

float hash2(vec2 v){ return fract(sin(dot(v, vec2(127.1,311.7)))*43758.5453); }
float noise2(vec2 v){ vec2 i=floor(v), f=fract(v); f=f*f*(3.-2.*f);
  return mix(mix(hash2(i),hash2(i+vec2(1,0)),f.x), mix(hash2(i+vec2(0,1)),hash2(i+vec2(1,1)),f.x), f.y); }
/* How high each ridge stands above this spot, worked out once per column in heights(). */
float height(float u, float row){
  float c=u*COLUMNS-.5, i=floor(c), y=(row+.5)/LAYERS;
  vec4 l=texture2D(range,vec2((i+.5)/COLUMNS,y)), r=texture2D(range,vec2((i+1.5)/COLUMNS,y));
  return mix(l.r+l.g/255.,r.r+r.g/255.,c-i)*2.-.7;
}

vec3 skyAt(vec2 uv, float x, vec3 top, vec3 low, float horizon, float dusk, float dawn){
  float up=clamp((uv.y-horizon)/(1.-horizon),0.,1.);
  vec3 sky=mix(low,top,pow(up,mix(.55,.40,dawn)));

  /* Slow veils of light that wander over the night sky. */
  float along=x+travel*.12;
  float warp=noise2(vec2(along*1.6+time*.06,time*.08))*.35;
  float veil=noise2(vec2(along*2.4-time*.11+warp*3.,uv.y*2.2+warp*4.-time*.06));
  veil=smoothstep(.42,.95,veil)*smoothstep(.0,.35,up)*(1.-smoothstep(.6,1.1,up));
  sky+=mix(vec3(.03,.20,.19),vec3(.10,.13,.13),dusk)*veil*(1.-dawn);

  /* Stars go out as the day comes. */
  vec2 cell=gl_FragCoord.xy/size.y*70.; vec2 id=floor(cell); float s=hash2(id);
  vec2 at=vec2(hash2(id+3.1),hash2(id+7.7))*.7+.15;
  float star=step(.955,s)*smoothstep(.09,.0,length(fract(cell)-at))*(.55+.45*sin(time*1.3+s*400.));
  sky+=star*smoothstep(.1,.5,up)*(1.-smoothstep(.2,.85,day))*.75;

  /* The sun, coming up behind the range. */
  vec2 sun=vec2(size.x>size.y*1.2?.36:0.,mix(.10,.445,dawn)); float r=length(vec2(x-sun.x,uv.y-sun.y));
  sky+=dawn*(vec3(1.,.55,.28)*.42*exp(-r*4.2)+vec3(1.,.86,.62)*smoothstep(.087,.084,r));
  return sky;
}

void main(){
  vec2 uv=gl_FragCoord.xy/size; float aspect=size.x/size.y;
  float x=(uv.x-.5)*min(aspect,2.2)+pointer.x*.02;
  float dusk=smoothstep(0.,.5,day), dawn=smoothstep(.5,1.,day);

  vec3 top=mix(mix(vec3(.010,.062,.115),vec3(.050,.115,.185),dusk),vec3(.060,.170,.270),dawn);
  vec3 low=mix(mix(vec3(.060,.330,.400),vec3(.270,.340,.390),dusk),vec3(1.,.640,.390),dawn);
  float horizon=mix(.40,.34,dawn);

  /* Front to back: what a nearer ridge hides is never worked out. */
  vec3 col=vec3(0.); float open=1.;
  for(int k=0;k<${LAYERS};k++){
    float i=LAYERS-1.-float(k);
    float h=height(uv.x,i);
    float inside=smoothstep(-1.2/size.y,1.2/size.y,h-uv.y);
    if(inside<=0.) continue;
    float d=i/(LAYERS-1.);
    vec3 rock=mix(mix(low,top,.55),mix(vec3(.008,.035,.055),vec3(.02,.055,.075),dawn),pow(d,.55));
    float depth=h-uv.y;
    rock=mix(rock,low,(1.-d)*.55*smoothstep(.0,.26,depth)*mix(1.,.75,dawn));
    rock+=mix(mix(vec3(.10,.42,.46),vec3(.40,.42,.42),dusk),vec3(.95,.48,.20),dawn)*exp(-max(depth,0.)*120.)*mix(.55,.16,d);
    col+=rock*inside*open; open*=1.-inside;
    if(open<.01) break;
  }
  if(open>=.01) col+=open*skyAt(uv,x,top,low,horizon,dusk,dawn);
  col+=(hash2(gl_FragCoord.xy+fract(time))-.5)/160.; /* fine grain, so the sky has no steps */
  gl_FragColor=vec4(col,1.);
}`;

const wave = new Float32Array(4096).map((_, i) => { const v = Math.sin(i * 78.233 + 11.13) * 43758.5453; return v - Math.floor(v); });
function noise(x: number) {
  const i = Math.floor(x);
  const f = x - i;
  const a = wave[i & 4095];
  return a + (wave[(i + 1) & 4095] - a) * f * f * (3 - 2 * f);
}
/** Peaks, not hills: sharp at the top, with smaller ridges on their sides. */
function ridge(x: number) {
  let h = 0;
  let size = 0.55;
  for (let i = 0; i < 6; i++) {
    h += size * (1 - Math.abs(2 * noise(x) - 1));
    x = x * 2.07 + 13.7;
    size *= 0.45;
  }
  return h;
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

interface View { time: number; travel: number; day: number; lift: number; aspect: number; tilt: number }
/** Every ridge's outline right now. A height goes into two bytes, so it stays smooth. */
function heights(into: Uint8Array, { time, travel, day, lift, aspect, tilt }: View) {
  const dawn = Math.min(1, Math.max(0, day * 2 - 1));
  for (let i = 0; i < LAYERS; i++) {
    const d = i / (LAYERS - 1);
    const base = mix(0.33, -0.2, d ** 0.85) + lift * mix(0.05, -0.08, d) - dawn * mix(0.1, 0.05, d) + tilt * 0.014 * d;
    const zoom = mix(2.3, 1.05, d);
    const start = time * mix(0.014, 0.12, d * d) + travel * mix(0.06, 0.45, d) + i * 37.3;
    for (let c = 0; c < COLUMNS; c++) {
      const x = ((c + 0.5) / COLUMNS - 0.5) * aspect;
      const swell = Math.sin(x * mix(3, 1.8, d) - time * mix(0.4, 0.85, d) + i * 1.9) * mix(0.01, 0.032, d);
      const h = Math.min(0.9999, Math.max(0, (base + ridge(x * zoom + start) * mix(0.2, 0.36, d) + swell + 0.7) / 2)) * 255;
      const at = (i * COLUMNS + c) * 4;
      into[at] = h;
      into[at + 1] = (h - Math.floor(h)) * 255;
    }
  }
}

function build(gl: WebGLRenderingContext) {
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [what, how] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, what, how);
  return (name: string) => gl.getUniformLocation(program, name);
}

/** Starts drawing. `still`: only moves when you scroll. Returns how to stop, or null where it can't run. */
export function startLandscape(canvas: HTMLCanvasElement, { still }: { still: boolean }): (() => void) | null {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
  const find = gl && build(gl);
  if (!gl || !find) return null;
  const at = Object.fromEntries(['size', 'time', 'travel', 'day', 'pointer'].map((n) => [n, find(n)]));

  // Starts sharp, and gets coarser by itself on slow devices. You don't see it in mist.
  let quality = Math.min(window.devicePixelRatio || 1, 1.25) * (innerWidth > 1000 ? 0.85 : 1);
  const resize = () => {
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * quality));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * quality));
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  const target = () => {
    const dawn = document.querySelector('[data-dawn]')?.getBoundingClientRect();
    const long = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    const rise = dawn ? Math.min(1, Math.max(0, 1 - dawn.top / innerHeight)) : 0;
    return { scroll: scrollY / innerHeight, day: Math.min(1, (scrollY / long) * 0.5 + rise * 0.5) };
  };
  const now = target();
  const aim = { x: 0, y: 0 };
  const pointer = { x: 0, y: 0 };
  let time = 40;
  let last = performance.now();
  let frame = 0;
  let slow = 0;
  let drawn = false;

  const range = new Uint8Array(COLUMNS * LAYERS * 4);
  const draw = () => {
    heights(range, { time, travel: now.scroll, day: now.day, lift: 1 - Math.exp(-now.scroll * 0.9), aspect: Math.min(canvas.width / canvas.height, 2.2), tilt: pointer.y });
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, COLUMNS, LAYERS, 0, gl.RGBA, gl.UNSIGNED_BYTE, range);
    gl.uniform2f(at.size, canvas.width, canvas.height);
    gl.uniform1f(at.time, time);
    gl.uniform1f(at.travel, now.scroll);
    gl.uniform1f(at.day, now.day);
    gl.uniform2f(at.pointer, pointer.x, pointer.y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const tick = (t: number) => {
    const gap = Math.min(100, t - last);
    last = t;
    if (!still) time += gap / 1000;
    const ease = 1 - Math.exp(-gap / (still ? 1 : 130)); // glides after you instead of jumping
    const to = target();
    now.scroll += (to.scroll - now.scroll) * ease;
    now.day += (to.day - now.day) * ease;
    pointer.x += (aim.x - pointer.x) * ease * 0.4;
    pointer.y += (aim.y - pointer.y) * ease * 0.4;
    slow = gap > 20 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow > 24 && quality > 0.55) { quality = Math.max(0.55, quality * 0.85); slow = 0; resize(); }
    if (!still || Math.abs(to.scroll - now.scroll) + Math.abs(to.day - now.day) > 1e-5 || !drawn) { draw(); drawn = true; }
    frame = requestAnimationFrame(tick);
  };
  const wake = () => {
    cancelAnimationFrame(frame);
    if (!document.hidden) { last = performance.now(); frame = requestAnimationFrame(tick); }
  };
  const onPointer = (e: PointerEvent) => {
    if (still || e.pointerType !== 'mouse') return;
    aim.x = (e.clientX / innerWidth) * 2 - 1;
    aim.y = (e.clientY / innerHeight) * 2 - 1;
  };
  const watcher = new ResizeObserver(() => { resize(); draw(); });
  watcher.observe(canvas);
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('pointermove', onPointer, { passive: true });
  resize();
  wake();
  return () => {
    cancelAnimationFrame(frame);
    watcher.disconnect();
    document.removeEventListener('visibilitychange', wake);
    window.removeEventListener('pointermove', onPointer);
  };
}
