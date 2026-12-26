(() => {
    const viewer = document.querySelector('.viewer');
    const canvas = viewer.querySelector('canvas');
    const poster = viewer.querySelector('img');
    const controls = viewer.querySelector('.controls');
    const spin = document.querySelector('#spin');
    const explode = document.querySelector('#explode');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');

    // The export has a common axis along local Y. Work in its original coordinates
    // so that the teeth retain their relative phase when the assembly starts.
    const vertex = `#version 300 es
    layout(location=0) in vec3 position;
    layout(location=1) in vec3 normal;
    uniform vec2 pivot, view;
    uniform float orbit, spin, lift, zoom;
    out vec3 n;
    out float height, radius;
    mat2 rot(float a) {
        float c = cos(a), s = sin(a);
        return mat2(c,s,-s,c);
    }
    void main() {
        vec3 p = position;
        height = p.y / 25.;
        p.y += lift - 12.5;
        p.xz = rot(orbit) * pivot + rot(spin) * (p.xz - pivot);
        n = normal;
        n.xz = rot(spin) * n.xz;
        radius = length(p.xz);
        p.xz = rot(view.x) * p.xz;
        n.xz = rot(view.x) * n.xz;
        p.yz = rot(view.y) * p.yz;
        n.yz = rot(view.y) * n.yz;
        gl_Position = vec4(p.xy * zoom / vec2(56., 46.6667), -p.z / 120., 1.);
    }`;
    const fragment = `#version 300 es
    precision highp float;
    in vec3 n;
    in float height, radius;
    uniform float sun, separation;
    uniform bool outline;
    out vec4 color;
    void main() {
        if (outline) {
            color = vec4(mix(vec3(.83,.88,.92), vec3(1.,.82,.48), sun), 1.);
            return;
        }
        vec3 N = normalize(n);
        float key = max(0., dot(N, normalize(vec3(-.55,.85,.45))));
        float fill = max(0., dot(N, normalize(vec3(.85,.15,.45))));
        float shade = .25 + .54*key + .15*fill + .10*max(N.z,0.);
        float recess = 1.-smoothstep(0.,.45, abs(height-.5));
        float inner = 1.-smoothstep(40.,46.,radius);
        shade *= 1.-recess*inner*.36*(1.-separation);
        vec3 base = mix(vec3(.54,.59,.64),vec3(1.,.55,.07),sun);
        color = vec4(base * shade,1.);
    }`;

    function programFor(gl) {
        const program = gl.createProgram();
        for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
            const shader = gl.createShader(type);
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
            gl.attachShader(program, shader);
            gl.deleteShader(shader);
        }
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
        gl.useProgram(program);
        return Object.fromEntries(['pivot','view','orbit','spin','lift','zoom','sun','separation','outline']
            .map(name => [name, gl.getUniformLocation(program, name)]));
    }

    // Weld coincident vertices across normal/UV seams. Keep creases, not
    // the triangulation inside each flat face or along a smooth curve.
    function creaseLines(positions, indices) {
        const vertices = new Map();
        const ids = new Uint16Array(positions.length / 3);
        for (let i = 0; i < ids.length; i++) {
            const key = positions.subarray(3*i, 3*i+3).join(',');
            if (!vertices.has(key)) vertices.set(key, i);
            ids[i] = vertices.get(key);
        }
        const edges = new Map(), lines = [];
        const threshold = Math.cos(28*Math.PI/180);
        function edge(a,b,face) {
            const key = Math.min(a,b)*65536 + Math.max(a,b);
            const other = edges.get(key);
            if (!other) {
                edges.set(key, face);
                return;
            }
            if (face[0]*other[0]+face[1]*other[1]+face[2]*other[2] < threshold) {
                lines.push(a,b);
            }
            edges.delete(key);
        }
        for (let i = 0; i < indices.length; i += 3) {
            const a = ids[indices[i]], b = ids[indices[i+1]], c = ids[indices[i+2]];
            const p = positions, j = 3*a, k = 3*b, l = 3*c;
            const ux = p[k]-p[j], uy = p[k+1]-p[j+1], uz = p[k+2]-p[j+2];
            const vx = p[l]-p[j], vy = p[l+1]-p[j+1], vz = p[l+2]-p[j+2];
            const x = uy*vz-uz*vy, y = uz*vx-ux*vz, z = ux*vy-uy*vx;
            const length = Math.hypot(x,y,z);
            if (!length) continue;
            const face = [x/length,y/length,z/length];
            edge(a,b,face);
            edge(b,c,face);
            edge(c,a,face);
        }
        return new Uint16Array(lines);
    }

    // Only the packed float positions/normals and 16-bit indices of gearset.glb
    // are needed. All five meshes share the same Blender root rotation.
    function loadParts(gl, data) {
        const header = new DataView(data);
        const length = header.getUint32(12, true);
        const model = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, length)));
        const binary = 28 + length;
        function readAccessor(index, type) {
            const a = model.accessors[index];
            const v = model.bufferViews[a.bufferView];
            if (a.componentType !== type || v.byteStride) throw Error('Unexpected gear mesh layout');
            const offset = binary + (v.byteOffset || 0) + (a.byteOffset || 0);
            const values = type === gl.FLOAT ? new Float32Array(data, offset, a.count*3)
                : new Uint16Array(data, offset, a.count);
            return { ...a, values };
        }
        return model.meshes.map(mesh => {
            const vao = gl.createVertexArray();
            gl.bindVertexArray(vao);
            const part = mesh.primitives[0];
            const pos = readAccessor(part.attributes.POSITION, gl.FLOAT);
            const normals = readAccessor(part.attributes.NORMAL, gl.FLOAT);
            [pos, normals].forEach(({ values }, location) => {
                gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
                gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
                gl.enableVertexAttribArray(location);
                gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0);
            });
            const { count, values } = readAccessor(part.indices, gl.UNSIGNED_SHORT);
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
            const lines = creaseLines(pos.values, values);
            const elements = new Uint16Array(count + lines.length);
            elements.set(values);
            elements.set(lines, count);
            gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, elements, gl.STATIC_DRAW);
            const x = (pos.min[0]+pos.max[0])/2, z = (pos.min[2]+pos.max[2])/2;
            const planet = Math.hypot(x,z) > 10;
            const ring = pos.max[0]-pos.min[0] > 80;
            return { vao, count, lineCount: lines.length, x: planet ? x : 0, z: planet ? z : 0, planet, ring };
        });
    }

    async function start() {
        const gl = canvas.getContext('webgl2', { alpha: true, antialias: true });
        if (!gl || location.protocol === 'file:') return;
        const response = await fetch('assets/geartools/gearset.glb');
        if (!response.ok) throw Error('Gear model unavailable');
        const parts = loadParts(gl, await response.arrayBuffer());
        const u = programFor(gl);
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.CULL_FACE);

        let yaw = -.35, pitch = .77, angle = 0, spread = 0, exploded = false;
        let reduced = motion.matches;
        let playing = !reduced, visible = true, frame = 0, last = 0;
        const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
        function request() {
            if (visible && !document.hidden && !frame) frame = requestAnimationFrame(draw);
        }
        function draw(now) {
            frame = 0;
            if (motion.matches !== reduced) {
                reduced = motion.matches;
                playing = !reduced;
                exploded = false;
                spread = 0;
            }
            const dt = Math.min(.05, (now-last)/1000);
            last = now;
            if (playing) angle = (angle + dt*.46) % (8*Math.PI);
            const target = Number(exploded);
            if (motion.matches || Math.abs(target-spread) < .001) spread = target;
            else spread += (target-spread)*Math.min(1,dt*10);
            const width = Math.round(viewer.clientWidth * Math.min(devicePixelRatio,2));
            if (canvas.width !== width) {
                canvas.width = width;
                canvas.height = Math.round(width*5/6);
                gl.viewport(0,0,width,canvas.height);
            }
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            gl.uniform2f(u.view,yaw,pitch);
            gl.uniform1f(u.separation,spread);
            const extent = 50*Math.sin(pitch) + (12.5+spread*30)*Math.cos(pitch);
            gl.uniform1f(u.zoom,Math.min(1,44/extent));
            // Fixed ring: carrier = sun * 18/(54+18). Equal sun and planet
            // tooth counts give planet spin = 2*carrier - sun in world space.
            const carrier = angle/4;
            // Draw all surfaces before depth-testing the visible edge strokes.
            function drawPart(part, outline) {
                const sun = !part.ring && !part.planet;
                gl.bindVertexArray(part.vao);
                gl.uniform2f(u.pivot,part.x,part.z);
                gl.uniform1f(u.orbit,carrier);
                gl.uniform1f(u.spin,part.ring ? 0 : sun ? angle : 2*carrier-angle);
                gl.uniform1f(u.sun,Number(sun));
                gl.uniform1f(u.lift,spread*(part.ring ? -30 : sun ? 30 : 0));
                if (outline) gl.drawElements(gl.LINES,part.lineCount,gl.UNSIGNED_SHORT,part.count*2);
                else gl.drawElements(gl.TRIANGLES,part.count,gl.UNSIGNED_SHORT,0);
            }
            gl.enable(gl.POLYGON_OFFSET_FILL);
            gl.polygonOffset(1,1);
            gl.uniform1i(u.outline,0);
            for (const part of parts) drawPart(part,false);
            gl.disable(gl.POLYGON_OFFSET_FILL);
            gl.uniform1i(u.outline,1);
            for (const part of parts) drawPart(part,true);
            const spinLabel = playing ? 'Pause' : 'Play';
            const explodeLabel = exploded ? 'Assemble' : 'Explode';
            if (spin.textContent !== spinLabel) spin.textContent = spinLabel;
            if (explode.textContent !== explodeLabel) explode.textContent = explodeLabel;
            if (playing || spread !== target) request();
        }

        let drag;
        canvas.addEventListener('pointerdown', e => {
            canvas.setPointerCapture(e.pointerId);
            drag = { id:e.pointerId, x:e.clientX, y:e.clientY, yaw, pitch };
        });
        canvas.addEventListener('lostpointercapture', () => drag = null);
        canvas.addEventListener('pointermove', e => {
            if (drag?.id !== e.pointerId) return;
            yaw = drag.yaw - (e.clientX-drag.x)*.01;
            pitch = clamp(drag.pitch+(e.clientY-drag.y)*.01,0,Math.PI/2);
            request();
        });
        canvas.addEventListener('keydown', e => {
            if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) return;
            e.preventDefault();
            yaw += (e.key==='ArrowLeft')*.12 - (e.key==='ArrowRight')*.12;
            pitch = clamp(pitch+(e.key==='ArrowDown')*.1-(e.key==='ArrowUp')*.1,0,Math.PI/2);
            request();
        });
        spin.onclick = () => { playing = !playing; request(); };
        explode.onclick = () => { exploded = !exploded; request(); };
        document.querySelector('#reset').onclick = () => { yaw = -.35; pitch = .77; angle = 0; exploded = false; spread = 0; request(); };
        motion.addEventListener('change', request);
        new ResizeObserver(request).observe(viewer);
        new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            if (visible) request();
            else { cancelAnimationFrame(frame); frame = 0; }
        }).observe(viewer);
        document.addEventListener('visibilitychange', request);
        canvas.addEventListener('webglcontextlost', () => {
            visible = false;
            poster.hidden = false;
            controls.hidden = canvas.hidden = true;
        });
        poster.hidden = true;
        controls.hidden = canvas.hidden = false;
        request();
    }
    start().catch(error => console.warn('Using static gear preview', error));
})();
