"use strict";
// Kompas 3D w czystym WebGL2 (bez bibliotek, działa offline).
// Układ modelu: tarcza leży w płaszczyźnie XY, +Y to przód telefonu, +Z wychodzi z tarczy.
// API: const c = createCompass3D(canvas); c.set({ mode, heading, target, locked }); c.level(x, y, z);
//   mode: "idle" (szuka) | "point" (wskazuje) | "arrived" (na miejscu); createCompass3D zwraca null bez WebGL2.

function createCompass3D(canvas) {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: true });
  if (!gl) return null;

  const TAU = Math.PI * 2, RAD = Math.PI / 180;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  // ------------------------------------------------------------ macierze (kolumnowo)
  const mul = (a, b) => {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  };
  const chain = (...m) => m.reduce(mul);
  const move = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  const scale = (x, y, z) => new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]);
  const rotX = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); };
  const rotY = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
  const rotZ = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); };

  // ------------------------------------------------------------ geometria: [x,y,z,nx,ny,nz]*
  const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  function tri(out, a, b, c) {
    const n = norm(cross(sub(b, a), sub(c, a)));
    for (const p of [a, b, c]) out.push(...p, ...n);
  }

  // Bryła obrotowa wokół Z; krawędzie ostrzejsze niż ~40° zostają ostre.
  function lathe(profile, seg = 144) {
    const segN = [];
    for (let i = 0; i + 1 < profile.length; i++) {
      const dr = profile[i + 1][0] - profile[i][0], dz = profile[i + 1][1] - profile[i][1], l = Math.hypot(dr, dz) || 1;
      segN.push([-dz / l, dr / l]);
    }
    const blend = (a, b) => {
      if (!b || a[0] * b[0] + a[1] * b[1] < 0.76) return a;
      const l = Math.hypot(a[0] + b[0], a[1] + b[1]); return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
    };
    const out = [];
    for (let i = 0; i < segN.length; i++) {
      const n0 = blend(segN[i], segN[i - 1]), n1 = blend(segN[i], segN[i + 1]);
      const [r0, z0] = profile[i], [r1, z1] = profile[i + 1];
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * TAU, b = ((j + 1) / seg) * TAU;
        const v = (r, z, n, t) => [r * Math.cos(t), r * Math.sin(t), z, n[0] * Math.cos(t), n[0] * Math.sin(t), n[1]];
        const A = v(r0, z0, n0, a), B = v(r0, z0, n0, b), C = v(r1, z1, n1, b), D = v(r1, z1, n1, a);
        out.push(...A, ...B, ...C, ...A, ...C, ...D);
      }
    }
    return out;
  }
  const arc = (cr, cz, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => {
    const a = (a0 + ((a1 - a0) * i) / n) * RAD; return [cr + r * Math.cos(a), cz + r * Math.sin(a)];
  });

  // Igła: symetryczny obrys z granią pośrodku, więc każda strona łapie inne światło.
  function needleMesh() {
    const edge = [[0, 0.86], [0.2, 0.36], [0.062, 0.43], [0.05, -0.34], [0.13, -0.6], [0, -0.5]];
    const ridge = [[0.86, 0.012], [0.4, 0.085], [0.4, 0.085], [-0.34, 0.06], [-0.48, 0.05], [-0.5, 0.05]];
    const out = [], e = 0.012, floor = -0.022;
    for (const s of [1, -1]) for (let i = 0; i + 1 < edge.length; i++) {
      const a = [s * edge[i][0], edge[i][1]], b = [s * edge[i + 1][0], edge[i + 1][1]];
      const A = [...a, e], B = [...b, e], RA = [0, ...ridge[i]], RB = [0, ...ridge[i + 1]];
      tri(out, A, B, RB); tri(out, A, RB, RA);
      const A0 = [...a, floor], B0 = [...b, floor];
      tri(out, A, A0, B0); tri(out, A, B0, B);
    }
    return out;
  }

  function roseMesh() {
    const out = [];
    const star = (len, waist, off, h) => {
      for (let k = 0; k < 4; k++) {
        const a = (k * 90 + off) * RAD, pt = (r, t, z) => [r * Math.sin(t), r * Math.cos(t), z];
        const tip = pt(len, a, 0.004), c = [0, 0, h];
        tri(out, c, pt(waist, a - 45 * RAD, 0.004), tip); tri(out, c, tip, pt(waist, a + 45 * RAD, 0.004));
      }
    };
    star(0.33, 0.1, 45, 0.034); star(0.5, 0.1, 0, 0.05);
    return out;
  }

  // Döner: warstwy mięsa na rożnie, nieregularne na obwodzie.
  function donerMesh() {
    const U = 160, V = 150, H = 1.4, P = [];
    for (let i = 0; i <= V; i++) for (let j = 0; j <= U; j++) {
      const t = i / V, a = (j / U) * TAU, k = 25 * t + 0.5 * Math.sin(a * 2 + t * 5) + 0.3 * Math.sin(a * 5 + t * 9);
      const slab = Math.pow(Math.abs(Math.sin(Math.PI * k)), 0.45);
      const wob = 0.016 * Math.sin(a * 3 + Math.floor(k) * 2.4) + 0.012 * Math.sin(a * 11 + t * 4) + 0.012 * Math.sin(a * 17 - t * 11);
      let r = 0.2 + 0.27 * Math.pow(t, 0.75) + 0.026 * slab + wob;
      r *= Math.min(1, Math.sqrt(Math.min(t, 1 - t) * 22) + 0.02);
      P.push([r * Math.cos(a), r * Math.sin(a), 0.1 + H * t]);
    }
    const at = (i, j) => P[i * (U + 1) + ((j + U) % U)];
    const vert = (i, j) => {
      const n = norm(cross(sub(at(i, j + 1), at(i, j - 1)), sub(at(Math.min(V, i + 1), j), at(Math.max(0, i - 1), j))));
      return [...at(i, j), ...n];
    };
    const out = [];
    for (let i = 0; i < V; i++) for (let j = 0; j < U; j++) {
      const A = vert(i, j), B = vert(i, j + 1), C = vert(i + 1, j + 1), D = vert(i + 1, j);
      out.push(...A, ...B, ...C, ...A, ...C, ...D);
    }
    return out;
  }

  function lubberMesh() {
    const out = [], a = [0, 1.0, 0.17], b = [-0.075, 1.15, 0.17], c = [0.075, 1.15, 0.17], t = [0, 1.105, 0.225];
    tri(out, a, t, b); tri(out, a, c, t); tri(out, b, t, c);
    return out;
  }

  // ------------------------------------------------------------ tarcza rysowana na canvasie
  // kolor (emalia/opisy) + mapa: R = wysokość, G = metal
  function cardTextures() {
    const S = 1024, mk = () => { const c = document.createElement("canvas"); c.width = c.height = S; return c; };
    const col = mk(), map = mk(), A = col.getContext("2d"), B = map.getContext("2d"), R = S / 2;
    A.fillStyle = "#07403e"; A.fillRect(0, 0, S, S);
    B.fillStyle = "#000"; B.fillRect(0, 0, S, S);
    for (const g of [A, B]) { g.translate(R, R); g.textAlign = "center"; g.textBaseline = "middle"; }
    const both = (color, metal, draw) => {
      A.fillStyle = A.strokeStyle = color; draw(A);
      B.fillStyle = B.strokeStyle = metal ? "#ff0" : "#f00"; draw(B);
    };
    const GOLD = "#f2c877", font = '"Avenir Next Condensed","Roboto Condensed","sans-serif-condensed","Bahnschrift","Arial Narrow",sans-serif';
    const ringLine = (r, w) => both(GOLD, true, (g) => { g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); });
    ringLine(R * 0.985, 7); ringLine(R * 0.6, 3); ringLine(R * 0.575, 1.6);
    for (let d = 0; d < 360; d += 3) {
      const big = d % 30 === 0, mid = d % 15 === 0;
      both(GOLD, true, (g) => {
        g.save(); g.rotate(d * RAD);
        const w = big ? 8 : mid ? 4.5 : 2.4, h = big ? 46 : mid ? 32 : 20;
        g.fillRect(-w / 2, -R * 0.955, w, h); g.restore();
      });
    }
    for (let d = 0; d < 360; d += 30) {
      const card = { 0: "N", 90: "E", 180: "S", 270: "W" }[d];
      both(card === "N" ? "#ff5a36" : card ? "#fff1d0" : "#d9c9a0", false, (g) => {
        g.save(); g.rotate(d * RAD); g.translate(0, -R * (card ? 0.735 : 0.775));
        g.font = `${card ? 800 : 600} ${card ? 128 : 50}px ${font}`;
        g.fillText(card || String(d), 0, 0); g.restore();
      });
    }
    return [col, map];
  }

  // ------------------------------------------------------------ shadery
  const VS = `#version 300 es
  layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
  uniform mat4 uM, uVP; out vec3 vW, vN, vL;
  void main(){ vec4 w = uM * vec4(aP,1.); vW = w.xyz; vN = mat3(uM) * aN; vL = aP; gl_Position = uVP * w; }`;

  const FS = `#version 300 es
  precision highp float;
  in vec3 vW, vN, vL; out vec4 o;
  uniform mat4 uM; uniform vec3 uEye, uBase; uniform float uMetal, uRough, uFade, uLock, uGlow;
  uniform int uKind; // 0 zwykły, 1 obudowa, 2 tarcza, 3 szkło, 4 cień, 5 mięso
  uniform sampler2D uCol, uMap;

  float box(vec3 d, vec3 n, vec3 u, vec2 h, float b){
    float k = dot(d,n); if (k <= .02) return 0.;
    vec3 v = cross(n,u); vec2 p = abs(vec2(dot(d,u), dot(d,v)) / k);
    vec2 q = 1. - smoothstep(h - b, h + b, p); return q.x * q.y * smoothstep(.02,.2,k);
  }
  // Proceduralne studio: ciepły softbox, chłodny pasek, żar grilla od dołu.
  vec3 env(vec3 d, float r){
    float b = .03 + r * .9, e = 1. / (1. + r * 1.6);
    vec3 c = mix(vec3(.02,.018,.016), vec3(.2,.19,.17), smoothstep(-.7,1.1,d.y + d.z*.35));
    c += vec3(1.,.86,.66) * 4.2 * e * box(d, normalize(vec3(-.55,.62,.62)), normalize(vec3(.75,.66,0.)), vec2(.55,.3), b);
    c += vec3(.55,.85,1.) * 3.2 * e * box(d, normalize(vec3(.9,.25,.42)), normalize(vec3(-.42,0.,.9)), vec2(.1,.95), b);
    c += vec3(.8,.95,1.) * 1.5 * e * box(d, normalize(vec3(.1,.98,.25)), vec3(1,0,0), vec2(1.1,.16), b);
    vec3 heat = mix(vec3(1.,.3,.07), vec3(.35,1.,.25), uLock);
    c += heat * 1.5 * e * box(d, normalize(vec3(.15,-.9,.35)), vec3(1,0,0), vec2(.9,.12), b + .42);
    return c;
  }
  vec3 irr(vec3 n){
    vec3 c = mix(vec3(.05,.08,.09), vec3(.3,.36,.36), n.y*.35 + n.z*.35 + .4);
    c += vec3(1.,.86,.66) * 1.25 * max(dot(n, normalize(vec3(-.55,.62,.62))),0.);
    c += vec3(.55,.85,1.) * .35 * max(dot(n, normalize(vec3(.9,.25,.42))),0.);
    c += mix(vec3(1.,.3,.07), vec3(.35,1.,.25), uLock) * .35 * max(dot(n, vec3(.15,-.9,.35)),0.);
    return c;
  }
  float h3(vec3 p){ p = fract(p*.3183099+.1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  float noise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
    return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
  vec3 tone(vec3 x){ x *= .92; x = (x*(2.51*x+.03))/(x*(2.43*x+.59)+.14); return pow(clamp(x,0.,1.), vec3(1./2.2)); }
  vec3 lit(vec3 n, vec3 v, vec3 base, float metal, float rough){
    float nv = max(dot(n,v),0.), f = pow(1.-nv,5.);
    vec3 F0 = mix(vec3(.045), base, metal), F = F0 + (max(vec3(1.-rough),F0)-F0)*f;
    return base*(1.-metal)*irr(n) + F*env(reflect(-v,n), rough);
  }

  void main(){
    if (uKind == 4) { o = vec4(0.,0.,0., uFade); return; }
    vec3 v = normalize(uEye - vW), n = normalize(vN); if (dot(n,v) < 0.) n = -n;
    vec3 c, base = uBase; float rough = uRough, r = length(vL.xy), a = atan(vL.y, vL.x);

    if (uKind == 3) {
      float f = .026 + .8*pow(1.-max(dot(n,v),0.),5.);
      vec3 s = env(reflect(-v,n), .02) * f;
      o = vec4(tone(s*1.15) * uFade, clamp(f*.45,0.,.5) * uFade); return;
    }
    if (uKind == 1) {
      // radełkowany bok i szczotkowany wierzch pierścienia
      float side = smoothstep(1.165,1.185,r) * step(vL.z,.07) * step(-.12,vL.z);
      vec3 t = normalize(mat3(uM) * vec3(-sin(a),cos(a),0.));
      n = normalize(n + t * side * .75 * sin(a*110.));
      rough += (1.-side) * .1 * noise(vec3(r*150., a*3., 1.));
      c = lit(n,v,base,1.,rough) * mix(1., .72 + .28*cos(a*110.), side);
      c *= mix(.45,1.,smoothstep(-.3,.02,vL.z));
      // wewnętrzna krawędź zapala się po namierzeniu
      float rim = smoothstep(1.035,1.0,r) * step(0.,vL.z);
      c = mix(c, c*.5 + vec3(.32,1.,.2)*1.5, rim*uLock);
    } else if (uKind == 2) {
      vec2 uv = vL.xy/.965*.5+.5; vec4 m = texture(uMap,uv);
      float px = 1.6/1024.;
      vec2 g = vec2(texture(uMap,uv+vec2(px,0)).r - texture(uMap,uv-vec2(px,0)).r,
                    texture(uMap,uv+vec2(0,px)).r - texture(uMap,uv-vec2(0,px)).r);
      vec3 tex = pow(texture(uCol,uv).rgb, vec3(2.2));
      mat3 M = mat3(uM);
      vec3 nn = normalize(M * vec3(-g*.55,1.));
      // giloszowana emalia: fale wygrawerowane pod przezroczystym szkliwem
      float wave = 96.*a + 1.6*sin(r*46.), fade = smoothstep(.2,.62,r);
      vec2 ta = vec2(-sin(a),cos(a)), ra = vec2(cos(a),sin(a));
      vec3 ng = normalize(M * vec3((ta*sin(wave)*.17 + ra*cos(r*92.)*.05)*fade, 1.));
      vec3 enamel = tex*irr(nn)*.4 + tex*env(reflect(-v,ng),.4)*.75;
      vec3 paint = tex*irr(nn)*1.05;
      vec3 body = mix(enamel, paint, m.r*(1.-m.g));
      float f = .012 + .4*pow(1.-max(dot(nn,v),0.),5.);
      body += env(reflect(-v,nn),.06)*f;
      c = mix(body, lit(nn,v,vec3(1.,.66,.28),1.,.3)*1.25, m.g);
      // cień obudowy
      vec2 w = (M * vec3(vL.xy,0.)).xy; float sh = length(w/vec2(1.,.86) - vec2(.05,-.05));
      c *= mix(.3,1.,smoothstep(.98,.74,sh)) ;
      c += vec3(.2,.9,.12) * uLock * .3 * smoothstep(.7,.97,r);
    } else if (uKind == 5) {
      float k = noise(vL*vec3(17.,17.,7.)), q = noise(vL*vec3(38.,38.,60.)), depth = smoothstep(-.015,.045, r - (.2+.27*pow(clamp((vL.z-.1)/1.4,0.,1.),.75)));
      base = mix(vec3(.07,.012,.005), vec3(.36,.1,.028), depth);
      base = mix(base, vec3(.62,.27,.085), smoothstep(.5,.85,k)*.75*depth);
      base = mix(base, vec3(.035,.01,.005), smoothstep(.55,.9,q)*.75);
      n = normalize(n + (vec3(q,noise(vL*30.+7.),k)-.5)*.5);
      c = lit(n,v,base,0.,.3+.3*q) + env(reflect(-v,n),.22)*.05;
      c += vec3(1.,.25,.04)*.14*max(-n.y,0.);
    } else {
      c = lit(n,v,base,uMetal,rough);
      if (uMetal < .5) c += env(reflect(-v,n),.05) * (.05 + .5*pow(1.-max(dot(n,v),0.),5.));
      c += base * uGlow;
    }
    o = vec4(tone(c) * uFade, uFade);
  }`;

  // Iskry z rusztu
  const PVS = `#version 300 es
  layout(location=0) in vec4 aS; uniform mat4 uM, uVP; uniform float uT, uA, uPx; out float vA;
  void main(){ float t = fract(aS.w + uT*(.12+.16*aS.z)); float a = aS.x*6.283 + t*2.2*(aS.y-.5);
    float r = .55 + aS.y*.5 + .15*sin(t*7.+aS.x*9.);
    gl_Position = uVP * uM * vec4(r*cos(a), r*sin(a), .1 + t*1.9, 1.);
    vA = uA * smoothstep(0.,.12,t) * (1.-t); gl_PointSize = uPx*(1.4+2.6*aS.z); }`;
  const PFS = `#version 300 es
  precision mediump float; in float vA; out vec4 o;
  void main(){ float d = length(gl_PointCoord-.5)*2.; float g = exp(-d*d*4.)*vA; o = vec4(vec3(1.,.55,.16)*g*1.6, 0.); }`;

  // ------------------------------------------------------------ zasoby GPU
  let prog, sparks, U, PU, mesh;
  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    const u = {};
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; i < n; i++) {
      const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name);
    }
    return [p, u];
  }
  function upload(data, sizes) {
    const vao = gl.createVertexArray(), stride = sizes.reduce((a, b) => a + b);
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    let off = 0;
    sizes.forEach((s, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, s, gl.FLOAT, false, stride * 4, off * 4); off += s; });
    return { vao, count: data.length / stride };
  }
  function build() {
    [prog, U] = program(VS, FS); [sparks, PU] = program(PVS, PFS);
    const m = (d) => upload(d, [3, 3]);
    mesh = {
      body: m(lathe([[0, -0.36], [0.86, -0.36], ...arc(0.98, -0.16, 0.2, -90, 0, 10), [1.19, -0.12], [1.19, 0.07],
        ...arc(1.12, 0.1, 0.07, 0, 90, 8), [1.05, 0.17], [1.035, 0.155], [0.985, 0.06], [0.965, -0.01]], 200)),
      card: m(lathe([[0.965, 0], [0.5, 0], [0, 0]], 128)),
      rose: m(roseMesh()),
      needle: m(needleMesh()),
      hub: m(lathe([[0.115, 0.05], [0.115, 0.13], ...arc(0.07, 0.13, 0.045, 0, 90, 6), [0.05, 0.17], ...arc(0, 0.16, 0.048, 20, 90, 6)], 64)),
      glass: m(lathe(Array.from({ length: 25 }, (_, i) => { const t = 1 - i / 24; return [1.03 * t, 0.15 + 0.27 * (1 - t * t)]; }), 128)),
      lubber: m(lubberMesh()),
      doner: m(donerMesh()),
      plate: m(lathe([[0.62, 0.02], [0.62, 0.06], ...arc(0.6, 0.06, 0.02, 0, 90, 4), [0.5, 0.055], [0, 0.055]], 96)),
      spit: m(lathe([[0.026, 0.02], [0.026, 1.86], [0.05, 1.88], [0.062, 1.93], [0.05, 1.98], [0, 2.0]], 24)),
      tomato: m(lathe(Array.from({ length: 17 }, (_, i) => { const a = (-90 + (180 * i) / 16) * RAD; return [0.2 * Math.cos(a), 1.55 + 0.1 * Math.sin(a)]; }), 48)),
      sparks: upload(Array.from({ length: 70 * 4 }, (_, i) => { const x = Math.sin(i * 127.1 + 3) * 43758.5453; return x - Math.floor(x); }), [4]),
    };
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    cardTextures().forEach((src, i) => {
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    });
    gl.enable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  // ------------------------------------------------------------ stan i sprężyny
  const state = { mode: "idle", heading: 0, target: 0, locked: false };
  const spring = (x, k, c) => ({ x, v: 0, to: x, k, c });
  const card = spring(0, 80, 16), needle = spring(35, 48, 8.5);   // igła lekko „przelatuje” cel jak prawdziwa
  const lock = spring(0, 90, 19), arrive = spring(0, 34, 9), roll = spring(0, 60, 15), pitch = spring(0.56, 60, 15);
  const springs = [card, needle, lock, arrive, roll, pitch];
  const aim = (s, deg) => { s.to = s.x + (((deg - s.x) % 360) + 540) % 360 - 180; };   // najkrótszą drogą

  function step(dt, time) {
    if (state.mode === "idle") {
      card.to = calm.matches ? 0 : -time * 9;
      needle.to = calm.matches ? 35 : 70 * Math.sin(time * 0.7) + 25 * Math.sin(time * 1.9);
    } else { aim(card, -state.heading); aim(needle, state.target - state.heading); }
    lock.to = state.mode === "point" && state.locked ? 1 : 0;
    arrive.to = state.mode === "arrived" ? 1 : 0;
    let moving = false;
    for (const s of springs) {
      if (calm.matches) { s.x = s.to; s.v = 0; continue; }
      for (let i = 0; i < 4; i++) { s.v += (s.k * (s.to - s.x) - s.c * s.v) * (dt / 4); s.x += s.v * (dt / 4); }
      if (Math.abs(s.to - s.x) > 0.002 || Math.abs(s.v) > 0.01) moving = true;
    }
    return moving;
  }

  // ------------------------------------------------------------ rysowanie
  function part(m, M, { kind = 0, base = [1, 1, 1], metal = 0, rough = 0.3, fade = 1, glow = 0 } = {}) {
    gl.uniformMatrix4fv(U.uM, false, M); gl.uniform1i(U.uKind, kind); gl.uniform3fv(U.uBase, base);
    gl.uniform1f(U.uMetal, metal); gl.uniform1f(U.uRough, rough); gl.uniform1f(U.uFade, fade); gl.uniform1f(U.uGlow, glow);
    gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.count);
  }
  const BRASS = [0.98, 0.56, 0.2], CHILI = [0.8, 0.026, 0.008], GREEN = [0.25, 0.95, 0.12];

  function draw(time) {
    const px = Math.min(devicePixelRatio || 1, 2), w = Math.round(canvas.clientWidth * px), h = Math.round(canvas.clientHeight * px);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const A = Math.max(0, arrive.x), L = Math.min(1, Math.max(0, lock.x));
    const D = 6.4, half = 1.36, asp = w / h, f = D / half / Math.max(1, 1 / asp), zn = 2, zf = 12;
    const P = new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (zf + zn) / (zn - zf), -1, 0, 0, (2 * zf * zn) / (zn - zf), 0]);
    const VP = mul(P, move(0, 0, -D));
    const s = 1 - 0.25 * A;
    const root = chain(move(0, -0.66 * A, 0), rotY(roll.x), rotX(-(pitch.x + (1.18 - pitch.x) * A * 0.85)), scale(s, s, s));
    const spin = rotZ(-card.x * RAD), point = rotZ(-needle.x * RAD), away = Math.max(0, 1 - A * 1.6);

    gl.useProgram(prog);
    gl.uniformMatrix4fv(U.uVP, false, VP); gl.uniform3f(U.uEye, 0, 0, D); gl.uniform1f(U.uLock, L);
    gl.uniform1i(U.uCol, 0); gl.uniform1i(U.uMap, 1);
    gl.disable(gl.BLEND); gl.depthMask(true);
    part(mesh.body, root, { kind: 1, base: BRASS, rough: 0.14 });
    part(mesh.card, mul(root, spin), { kind: 2 });
    part(mesh.rose, chain(root, spin, move(0, 0, 0.004)), { base: BRASS, metal: 1, rough: 0.26 });

    // miękki cień igły: kilka przesuniętych, spłaszczonych kopii
    gl.enable(gl.BLEND); gl.depthMask(false);
    if (away > 0.02) for (let i = 0; i < 10; i++) {
      const q = i / 9, k = away * (0.97 + q * 0.07);
      part(mesh.needle, chain(root, move(0.03 + q * 0.055, -0.035 - q * 0.065, 0.056), point, scale(k, k, 0)), { kind: 4, fade: 0.075 });
    }
    if (A > 0.02) for (let i = 0; i < 6; i++) {
      const k = A * (0.8 + i * 0.09);
      part(mesh.card, chain(root, move(0.05, -0.05, 0.056), scale(k, k, 0)), { kind: 4, fade: 0.09 });
    }
    gl.disable(gl.BLEND); gl.depthMask(true);

    if (away > 0.02) {
      const up = chain(root, move(0, 0, 0.125), point, scale(away, away, away));
      part(mesh.needle, up, { base: CHILI.map((c, i) => c + (GREEN[i] - c) * L * 0.92), rough: 0.18, glow: 0.22 + 0.5 * L });
      part(mesh.hub, chain(root, scale(away, away, 1)), { base: BRASS, metal: 1, rough: 0.12 });
    }
    part(mesh.lubber, root, { base: L > 0.02 ? GREEN.map((g, i) => CHILI[i] + (g - CHILI[i]) * L) : CHILI, rough: 0.2, glow: 0.25 + 1.6 * L });
    if (A > 0.02) {
      const g = chain(root, rotZ(calm.matches ? 0 : time * 0.8), scale(A, A, A));
      part(mesh.plate, g, { base: BRASS, metal: 1, rough: 0.18 });
      part(mesh.spit, g, { base: [0.8, 0.82, 0.84], metal: 1, rough: 0.15 });
      part(mesh.doner, g, { kind: 5 });
      part(mesh.tomato, g, { base: [0.8, 0.035, 0.012], rough: 0.12, glow: 0.05 });
    }

    gl.enable(gl.BLEND); gl.depthMask(false);
    if (A > 0.05 && !calm.matches) {
      gl.useProgram(sparks);
      gl.uniformMatrix4fv(PU.uM, false, root); gl.uniformMatrix4fv(PU.uVP, false, VP);
      gl.uniform1f(PU.uT, time); gl.uniform1f(PU.uA, Math.min(1, A)); gl.uniform1f(PU.uPx, w / 190);
      gl.bindVertexArray(mesh.sparks.vao); gl.drawArrays(gl.POINTS, 0, mesh.sparks.count);
      gl.useProgram(prog);
    }
    if (away > 0.02) part(mesh.glass, root, { kind: 3, fade: away });
    gl.depthMask(true);
  }

  // Pętla rysuje tylko wtedy, gdy coś się rusza (bateria).
  let raf = 0, last = 0;
  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); last = now;
    const moving = step(dt, now / 1000);
    const live = !calm.matches && state.mode !== "point";
    draw(now / 1000);
    if (moving || live) wake(); else last = 0;
  }
  function wake() { if (!raf && !document.hidden && !gl.isContextLost()) raf = requestAnimationFrame(frame); }

  build();
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; });
  canvas.addEventListener("webglcontextrestored", () => { build(); wake(); });
  document.addEventListener("visibilitychange", () => { last = 0; wake(); });
  calm.addEventListener("change", wake);
  new ResizeObserver(wake).observe(canvas);
  const clamp = (x, m) => Math.max(-m, Math.min(m, x));
  addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    roll.to = clamp(e.clientX / innerWidth - 0.5, 0.5) * 0.7; pitch.to = 0.56 - clamp(e.clientY / innerHeight - 0.5, 0.5) * 0.5; wake();
  });
  wake();

  return {
    set(next) { Object.assign(state, next); wake(); },
    // Kompas leży poziomo jak prawdziwy. (x, y, z) = kierunek „do góry” świata w układzie ekranu:
    // telefon płasko → widok z góry, podniesiony → coraz bardziej z boku, ale najwyżej 62°, żeby tarcza była czytelna.
    level(x, y, z) {
      pitch.to = y > 0 ? 62 * RAD * y : Math.max(-0.2, y * 0.5);
      roll.to = clamp(Math.atan2(x, Math.max(z, 0.45)), 0.6);
      wake();
    },
    settle() { for (let i = 0; i < 400; i++) step(0.016, 0); draw(0); },
  };
}
