(function (global) {
    const FS = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 R; uniform float T, COV, SW, TH, IN;
uniform int NS; uniform vec3 BG, SH;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),u.x),mix(h(i+vec2(0,1)),h(i+1.),u.x),u.y);}
float fbm(vec2 p){float a=.5,s=0.;mat2 r=mat2(.8,.6,-.6,.8);
  for(int i=0;i<5;i++){s+=a*n(p);p=r*p*2.03+11.7;a*=.5;}return s/.96875;}
float lobe(float l,float mu,float s1,float s2){float t=(l-mu)/(l<mu?s1:s2);return exp(-.5*t*t);}
vec3 cie(float l){
  return vec3(1.056*lobe(l,599.8,37.9,31.0)+0.362*lobe(l,442.0,16.0,26.7)-0.065*lobe(l,501.1,20.4,26.2),
              0.821*lobe(l,568.8,46.9,40.5)+0.286*lobe(l,530.9,16.3,31.1),
              1.217*lobe(l,437.0,11.8,36.0)+0.681*lobe(l,459.0,26.0,13.8));}
vec3 film(float d){
  const float r1=.20, r2=.13, nf=1.45; vec3 xyz=vec3(0), w=vec3(0);
  for(int i=0;i<16;i++){ if(i>=NS) break;
    float l=mix(400.,700.,float(i)/float(NS-1));
    float r=r1*r1+r2*r2+2.*r1*r2*cos(12.56637*nf*d/l+3.14159);
    vec3 c=cie(l); xyz+=c*r; w+=c; }
  mat3 m=mat3(3.2406,-.9689,.0557,-1.5372,1.8758,-.2040,-.4986,.0415,1.0570);
  return max(m*xyz,0.)/max(m*w,vec3(1e-4));
}
void main(){
  vec2 uv=(gl_FragCoord.xy-.5*R)/R.y; vec2 p=uv*2.2; float t=T;
  vec2 q=p+SW*.9*vec2(fbm(p+vec2(0.,t*.06)),fbm(p+vec2(5.2,1.3)-t*.05));
  vec2 r=p+SW*1.3*vec2(fbm(q*1.4+vec2(1.7,9.2)+t*.04),fbm(q*1.4+vec2(8.3,2.8)-t*.03));
  float thr=mix(.64,.38,COV);
  float mk=smoothstep(thr-.07,thr+.07,fbm(r*.55+vec2(3.1,-2.)));
  float d=TH*(90.+620.*smoothstep(.2,.85,fbm(r*1.6)));
  d=mk*d;
  float ag=fbm(p*9.)*.6+h(floor(gl_FragCoord.xy))*.4;
  float sh=smoothstep(.25,.9,fbm(p*.35+vec2(t*.01,0.)));
  vec3 col=BG*(.8+.4*ag)+SH*sh*.55+film(d)*IN*5.*sqrt(clamp(mk,0.,1.));
  col=pow(1.-exp(-col*1.15),vec3(1./2.2));
  o=vec4(col+(h(gl_FragCoord.xy+fract(T))-.5)/255.,1.);
}`;
    const VS = `#version 300 es
in vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`;

    const DEFAULTS = {
        target: null, // element to fill; null = whole page, fixed behind content
        coverage: 0.55,
        swirl: 2,
        thickness: 1.21,
        intensity: 0.75,
        speed: 0.1,
        quality: 1, // render scale vs. screen pixels; backgrounds can go low
        samples: 8, // wavelengths: 4, 8 or 16
        interactive: true, // mouse movement speeds up the swirl
        backgroundColor: "#0b0b0d",
        sheenColor: "#2a2f38",
        scrollSync: false, // scrollbar position scrubs time instead of a free-running clock
        scrollRange: 60, // how much T spans across the full scroll range
        scrollEase: 10, // higher = snaps to the scrolled-to frame faster
        scrollContainer: null, // element whose scrollTop drives it; null = the window
    };

    const lin = (hex) =>
        [1, 3, 5].map((i) => {
            const c = parseInt(hex.slice(i, i + 2), 16) / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });

    function mount(opts) {
        const o = Object.assign({}, DEFAULTS, opts);
        const host = o.target || document.body;
        const full = !o.target;

        const cv = document.createElement("canvas");
        cv.setAttribute("aria-hidden", "true");
        Object.assign(cv.style, {
            position: full ? "fixed" : "absolute",
            inset: "0",
            width: "100%",
            height: "100%",
            zIndex: full ? "-1" : "0",
            pointerEvents: "none",
            display: "block",
        });
        if (!full && getComputedStyle(host).position === "static")
            host.style.position = "relative";
        host.prepend(cv);

        const gl = cv.getContext("webgl2", { antialias: false });
        if (!gl) {
            // fallback: soft glows in film colours
            cv.remove();
            const f = document.createElement("div");
            f.setAttribute("aria-hidden", "true");
            Object.assign(f.style, cv.style, {
                background: `radial-gradient(40% 50% at 30% 40%,#c2408a55,transparent),radial-gradient(40% 50% at 70% 60%,#2fb7a855,transparent),radial-gradient(30% 40% at 55% 30%,#e0b23a44,transparent),${o.backgroundColor}`,
            });
            host.prepend(f);
            return {
                set() {},
                pause() {},
                play() {},
                destroy() {
                    f.remove();
                },
            };
        }

        const sh = (t, s) => {
            const x = gl.createShader(t);
            gl.shaderSource(x, s);
            gl.compileShader(x);
            if (!gl.getShaderParameter(x, gl.COMPILE_STATUS))
                console.error(gl.getShaderInfoLog(x));
            return x;
        };
        const pr = gl.createProgram();
        gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS));
        gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
        gl.bindAttribLocation(pr, 0, "a");
        gl.linkProgram(pr);
        gl.useProgram(pr);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(
            gl.ARRAY_BUFFER,
            new Float32Array([-1, -1, 3, -1, -1, 3]),
            gl.STATIC_DRAW,
        );
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        const U = {};
        ["R", "T", "COV", "SW", "TH", "IN", "NS", "BG", "SH"].forEach(
            (k) => (U[k] = gl.getUniformLocation(pr, k)),
        );

        const reduced = matchMedia("(prefers-reduced-motion: reduce)");
        let paused = reduced.matches,
            onScreen = true,
            t = 7,
            targetT = t,
            last = performance.now(),
            raf = 0,
            moveEnergy = 0,
            lastX = null,
            lastY = null;
        const baseT = t;

        const scrollFrac = () => {
            const el = o.scrollContainer;
            const top = el ? el.scrollTop : window.scrollY || document.documentElement.scrollTop;
            const max = el
                ? el.scrollHeight - el.clientHeight
                : document.documentElement.scrollHeight - window.innerHeight;
            return max > 0 ? Math.min(1, Math.max(0, top / max)) : 0;
        };
        const syncScroll = () => {
            if (o.scrollSync) targetT = baseT + scrollFrac() * o.scrollRange;
        };

        const draw = () => {
            gl.uniform2f(U.R, cv.width, cv.height);
            gl.uniform1f(U.T, t);
            gl.uniform1f(U.COV, o.coverage);
            gl.uniform1f(U.SW, o.swirl);
            gl.uniform1f(U.TH, o.thickness);
            gl.uniform1f(U.IN, o.intensity);
            gl.uniform1i(U.NS, o.samples);
            gl.uniform3fv(U.BG, lin(o.backgroundColor));
            gl.uniform3fv(U.SH, lin(o.sheenColor));
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        };
        const resize = () => {
            const s = Math.min(devicePixelRatio || 1, 2) * o.quality;
            const w = Math.max(1, Math.round(cv.clientWidth * s)),
                h = Math.max(1, Math.round(cv.clientHeight * s));
            if (cv.width !== w || cv.height !== h) {
                cv.width = w;
                cv.height = h;
                gl.viewport(0, 0, w, h);
            }
            draw();
        };
        const ro = new ResizeObserver(resize);
        ro.observe(cv);
        const io = new IntersectionObserver((e) => {
            onScreen = e[0].isIntersecting;
        });
        io.observe(cv);

        // the canvas ignores pointer events so links stay clickable; listen on window instead
        const move = (e) => {
            if (!o.interactive || e.pointerType === "touch") return;
            if (lastX !== null) {
                const dx = e.clientX - lastX,
                    dy = e.clientY - lastY;
                moveEnergy = Math.min(2, moveEnergy + Math.hypot(dx, dy) * 0.004);
            }
            lastX = e.clientX;
            lastY = e.clientY;
        };
        window.addEventListener("pointermove", move, { passive: true });

        const scrollTarget = o.scrollContainer || window;
        scrollTarget.addEventListener("scroll", syncScroll, { passive: true });
        window.addEventListener("resize", syncScroll, { passive: true });
        syncScroll();

        const loop = (now) => {
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            const live = onScreen && ! document.hidden;

            if (live && ! paused) {
                if (o.scrollSync) {
                    t += (targetT - t) * Math.min(1, dt * o.scrollEase);
                    t += dt * moveEnergy;
                } else {
                    t += dt * (o.speed + moveEnergy);
                }
                moveEnergy = Math.max(0, moveEnergy - dt * 1.5);
                draw();
            }

            raf = requestAnimationFrame(loop);
        };

        raf = requestAnimationFrame(loop);

        const onMotion = () => {
            paused = reduced.matches;
            draw();
        };

        reduced.addEventListener("change", onMotion);

        return {
            set(next) {
                Object.assign(o, next);
                syncScroll();
                resize();
            },
            pause() {
                paused = true;
            },
            play() {
                paused = false;
            },
            destroy() {
                cancelAnimationFrame(raf);
                ro.disconnect();
                io.disconnect();
                window.removeEventListener("pointermove", move);
                scrollTarget.removeEventListener("scroll", syncScroll);
                window.removeEventListener("resize", syncScroll);
                reduced.removeEventListener("change", onMotion);
                gl.getExtension("WEBGL_lose_context")?.loseContext();
                cv.remove();
            },
        };
    }

    global.OilSlick = { mount };
})(window);
