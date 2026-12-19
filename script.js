// 便携版：three 及各 addons 由 index.html 以 UMD 脚本本地加载，挂在全局 THREE 下。
// 原版是 ES module import；这里改为从全局取，兼容 file:// 双击打开（无 CORS）。
const OrbitControls = THREE.OrbitControls;
const EffectComposer = THREE.EffectComposer;
const RenderPass = THREE.RenderPass;
const UnrealBloomPass = THREE.UnrealBloomPass;

// 1. Scene Setup
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
// Less fog to keep it crisp, or black fog for depth
scene.fog = new THREE.FogExp2(0x000000, 0.015);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(25, 8, 60);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
// Important for glowing effect
renderer.toneMapping = THREE.ReinhardToneMapping;
renderer.toneMappingExposure = 1.5;
document.body.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.2;
controls.minDistance = 30;
controls.maxDistance = 150;

// --- Post Processing (Bloom) ---
const renderScene = new RenderPass(scene, camera);

// Enhanced bloom settings for more dramatic glow
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 2.0, 0.6, 0.7);
bloomPass.threshold = 0.1;
bloomPass.strength = 1.8; // Increased strength for more glow
bloomPass.radius = 0.8;

const composer = new EffectComposer(renderer);
composer.addPass(renderScene);
composer.addPass(bloomPass);

let handTarget = new THREE.Vector3(0, 0, 0);
let hasHand = false;
let yawState = 0;
let pitchState = 0;
let filteredHand = new THREE.Vector3(0, 0, 0);
let prevFilteredHand = new THREE.Vector3(0, 0, 0);
let whaleVel = new THREE.Vector3(0, 0, 0);
let orbitPhase = 0;
const followCfg = { kp: 0.02, kd: 0.12, maxSpeed: 0.12, maxAccel: 0.006, deadband: 0.8, yawRate: 0.012, pitchRate: 0.010 };
let notFacingTimer = 0;
let lastTime = 0;
const videoEl = document.getElementById('webcam');
// 便携版：locateFile 返回内联 data URI，让 wasm/data/model 在 file:// 下也能加载（绕过 CORS）。
// 若映射里没有（例如非 SIMD 回退），退回本地相对路径。
const hands = new window.Hands({
    locateFile: f => (window.__HANDS_ASSETS__ && window.__HANDS_ASSETS__[f]) || `vendor/hands/${f}`
});
hands.setOptions({ maxNumHands: 1, modelComplexity: 1, minDetectionConfidence: 0.6, minTrackingConfidence: 0.6 });
hands.onResults(res => {
    if (res.multiHandLandmarks && res.multiHandLandmarks.length > 0) {
        const lm = res.multiHandLandmarks[0][8];
        const xn = lm.x;
        const yn = lm.y;
        const x = 25 - 80 * xn;
        const y = 20 - 40 * yn;
        handTarget.set(x, y, 0);
        hasHand = true;
    } else {
        hasHand = false;
    }
});
// 自己控制采集循环：绕开 MediaPipe Camera 类内部 play()/load() 竞争导致的 AbortError
async function startCamera() {
    try {
        videoEl.muted = true;
        const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 540 } },
            audio: false
        });
        videoEl.srcObject = stream;
        // play() 偶发被 load 打断抛 AbortError，这种可恢复，吞掉即可
        try {
            await videoEl.play();
        } catch (e) {
            if (e && e.name === 'AbortError') {
                console.warn('play 被 load 打断（可忽略）');
            } else {
                throw e;
            }
        }
        console.log('摄像头已接通:', videoEl.videoWidth + 'x' + videoEl.videoHeight);
        let busy = false;
        const loop = async () => {
            if (!busy && videoEl.readyState >= 2) {
                busy = true;
                try {
                    await hands.send({ image: videoEl });
                } catch (e) {
                    console.error('手势识别帧失败:', e && e.message);
                } finally {
                    busy = false;
                }
            }
            requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
    } catch (err) {
        console.error('摄像头启动失败:', err && err.name, err && err.message);
    }
}
startCamera();

// 2. Whale Particle Generation
const particleCount = 120000; 
const geometry = new THREE.BufferGeometry();
const positions = [];
const colors = [];
const sizes = [];
const originalPositions = [];
const particleTypes = []; // 0: Body, 1: Fin

// Enhanced Blue Palette for more realistic whale effect
const colorDeep = new THREE.Color(0x001155); // Deep Ocean Blue
const colorMid = new THREE.Color(0x0066cc); // Medium Blue
const colorBright = new THREE.Color(0x4499ff); // Bright Blue
const colorHighlight = new THREE.Color(0x88ddff); // Cyan highlight
const colorWhite = new THREE.Color(0xffffff); // Pure white for edges

// Helper
function addPoint(x, y, z, colorMixin = 0.5, sizeVal = 1.0, type = 0) {
    positions.push(x, y, z);
    originalPositions.push(x, y, z);
    particleTypes.push(type);
    
    // Enhanced color mixing for more realistic whale appearance
    let c;
    if (colorMixin < 0.2) {
        c = colorDeep.clone();
    } else if (colorMixin < 0.5) {
        c = colorDeep.clone().lerp(colorMid, (colorMixin - 0.2) / 0.3);
    } else if (colorMixin < 0.8) {
        c = colorMid.clone().lerp(colorBright, (colorMixin - 0.5) / 0.3);
    } else {
        c = colorBright.clone().lerp(colorHighlight, (colorMixin - 0.8) / 0.2);
    }
    
    // Add white highlights for edge definition
    if (Math.random() > 0.85) {
        c.lerp(colorWhite, Math.random() * 0.6);
    }
    
    // Boost color intensity for bloom effect
    c.multiplyScalar(1.8); 

    colors.push(c.r, c.g, c.b);
    sizes.push((Math.random() * 0.3 + 0.1) * sizeVal);
}

// --- Humpback Whale Shape (Enhanced Detail) ---
// Z range: -35 (tail) to 35 (head)
const bodyLength = 70;
const tailZ = -35;
const BODY_BLEND = 1.0;
const BLEND_START = 0.68;
const BLEND_END = 0.78;

// Increase body particle count for higher density and detail
for (let i = 0; i < 85000; i++) {
    const z = (Math.random() * bodyLength) + tailZ; // -35 to 35
    const t = (z - tailZ) / bodyLength; // 0 to 1

    // Seamless body-head blend
    const connectionRadius = 10 * Math.sin(Math.PI * 0.7);
    let r_body = 10 * Math.sin(Math.PI * t);
    if (t < 0.3) r_body *= t * 3.3;
    const th = Math.max(0, Math.min(1, (t - 0.7) / 0.3));
    let r_head = connectionRadius * Math.pow(Math.cos(th * Math.PI * 0.5), 0.35);
    if (t > 0.98) r_head *= (1 - (t - 0.98) * 40);
    const sRaw = (t - BLEND_START) / (BLEND_END - BLEND_START);
    const s = Math.max(0, Math.min(1, sRaw));
    const smoothS = s * s * (3 - 2 * s);
    const r = r_body * (1 - smoothS) + r_head * smoothS;
    
    // Enhanced surface sampling for better shell definition
    let shell = Math.pow(Math.random(), 0.05); // More surface bias
    if (shell < 0.85) shell = 0.92 + Math.random() * 0.08;

    const dist = r * shell;
    const angle = Math.random() * Math.PI * 2;
    
    const ex_body = 1.1;
    const ey_body = 0.9;
    const ex_head = 0.95;
    const ey_head = 1.15;
    const exBase = ex_body * (1 - smoothS) + ex_head * smoothS;
    const eyBase = ey_body * (1 - smoothS) + ey_head * smoothS;
    const sinA = Math.sin(angle);
    const cosA = Math.cos(angle);
    // Global dorsal straight line and ventral semicircle shaping
    const dorsalStraight = 0.80;  // stronger flattening on upper silhouette
    const ventralBulge   = 1.20;  // stronger rounding on lower silhouette
    const sideTaper      = 0.08 * Math.pow(Math.abs(cosA), 1.5); // narrow sides slightly
    const exEff = exBase * (1 - sideTaper);
    let eyEff = eyBase;
    if (sinA > 0) {
        eyEff = eyEff * (1 - dorsalStraight * Math.min(1, sinA)); // flatten top globally
    } else {
        eyEff = eyEff * (1 + ventralBulge * Math.min(1, -sinA));  // round bottom globally
    }
    let x = dist * Math.cos(angle) * exEff; 
    let y = dist * Math.sin(angle) * eyEff; 
    // Ventral semicircle along the length (center at front-mid body)
    const zMid = tailZ + bodyLength * 0.65; // around chest
    const semiR = bodyLength * 0.50;
    const semiAmp = 2.4;
    const wSemi = Math.exp(-Math.pow((t - 0.60) / 0.25, 2)); // fade near ends
    const semiTerm = Math.max(0, 1 - Math.pow((z - zMid) / semiR, 2));
    const ySemi = semiAmp * wSemi * Math.sqrt(semiTerm);
    y -= ySemi * Math.max(0, -sinA);
    
    // Enhanced Ventral Pleats (Throat Grooves)
    if (t > 0.4 && t < 0.9 && y < -1.5) {
        const grooveSpacing = 0.5;
        const xQuantized = Math.round(x / grooveSpacing) * grooveSpacing;
        
        if (Math.abs(x - xQuantized) < 0.15) {
             x = xQuantized + (Math.random()-0.5)*0.08;
             // Brighter grooves with edge highlighting
             addPoint(x, y - 0.2, z, 0.9, 1.8, 0);
             continue;
        }
    }
    
    // Enhanced Head Tubercles
    if (t > 0.88 && y > 0.5) {
         if (Math.random() < 0.2) {
             addPoint(x, y + 0.8, z, 0.95, 3.0, 0);
         }
    }
    
    // Dorsal ridge enhancement
    if (y > r * 0.7 && t > 0.2 && t < 0.8) {
        addPoint(x, y, z, 0.8, 1.5, 0);
    }
    
    // General body surface
    const surfaceIntensity = 0.3 + Math.random() * 0.4;
    addPoint(x, y, z, surfaceIntensity, 1.0, 0);
}

function radiusAtT(t) {
    const connectionRadius = 10 * Math.sin(Math.PI * 0.7);
    let r_body = 10 * Math.sin(Math.PI * t);
    if (t < 0.3) r_body *= t * 3.3;
    const th = Math.max(0, Math.min(1, (t - 0.7) / 0.3));
    let r_head = connectionRadius * Math.pow(Math.cos(th * Math.PI * 0.5), 0.35);
    if (t > 0.98) r_head *= (1 - (t - 0.98) * 40);
    const sRaw = (t - BLEND_START) / (BLEND_END - BLEND_START);
    const s = Math.max(0, Math.min(1, sRaw));
    const smoothS = s * s * (3 - 2 * s);
    return r_body * (1 - smoothS) + r_head * smoothS;
}

function exEyAtT(t) {
    const sRaw = (t - BLEND_START) / (BLEND_END - BLEND_START);
    const s = Math.max(0, Math.min(1, sRaw));
    const smoothS = s * s * (3 - 2 * s);
    const ex_body = 1.1;
    const ey_body = 0.9;
    const ex_head = 0.95;
    const ey_head = 1.15;
    const exBase = ex_body * (1 - smoothS) + ex_head * smoothS;
    const eyBase = ey_body * (1 - smoothS) + ey_head * smoothS;
    return [exBase, eyBase];
}

// (dorsal fin removed per request)

// (eyes removed per request)

// (mouth line removed per request)

// --- Enhanced Fins ---
const finCount = 15000; // More fin particles for better definition
for (let i = 0; i < finCount; i++) {
    const side = Math.random() > 0.5 ? 1 : -1;
    const t = Math.random(); 
    const finLen = 24; // Slightly longer fins
    const width = 4.5 * Math.sin(t * Math.PI) * (1 - t*0.15);
    
    // Enhanced shell distribution
    const thick = 0.8 * Math.sin(t * Math.PI);
    const yOffset = (Math.random() > 0.5 ? 1 : -1) * thick * (0.9 + Math.random()*0.1);
    
    const baseX = 8.5 * side;
    const baseY = -2.5;
    const baseZ = 14;
    const dirX = 1.3 * side;
    const dirY = -0.5;
    const dirZ = -0.7;
    
    let fx = baseX + t * finLen * dirX;
    let fy = baseY + t * finLen * dirY;
    let fz = baseZ + t * finLen * dirZ;
    
    const wVal = (Math.random() - 0.5) * width;
    
    // Enhanced leading edge bumps
    const wave = Math.sin(t * 25) * 0.9 * (t < 0.85 ? 1 : 0);
    if (wVal > width * 0.3) { 
        fx += wave * 0.6;
        fz += wave * 0.6;
    }

    fx += wVal * 0.25; 
    fz += wVal * 0.85; 
    fy += yOffset;

    // Enhanced edge definition
    const isEdge = Math.abs(wVal) > width * 0.35;
    const isTip = t > 0.8;
    const size = (isEdge || isTip) ? 2.0 : 1.0;
    const mix = (isEdge || isTip) ? 0.95 : 0.6;

    addPoint(fx, fy, fz, mix, size, 1);
}

// --- Tail (Improved Geometry) ---
const tailCount = 6000;
for (let i = 0; i < tailCount; i++) {
    // Tail starts at tailZ (-35)
    // We need to model the caudal peduncle (thick base) and the flukes (wings)
    
    // 0 to 1 param for length of tail
    const v = Math.random(); 
    
    // Tail length approx 15 units
    const tailLen = 14;
    const z = tailZ - (v * tailLen); 
    
    // Spread function
    // At v=0 (base), width is small (peduncle)
    // At v=1 (tip), width is wide
    
    const u = (Math.random() - 0.5) * 2; // -1 to 1
    
    // Width profile
    // Base width matches body end approx radius 2-3
    const baseW = 2.5;
    const tipW = 24;
    
    // Interpolate width
    // Power curve for natural spread
    const spread = Math.pow(v, 0.6); 
    const currentW = baseW * (1-v) + tipW * spread;
    
    let x = u * currentW;
    
    // Shape Cutout (Butterfly/Notch)
    // Elliptical trailing edge?
    // Let's use a shape function based on x and z
    
    // Normalized x (-1 to 1 relative to max width)
    const nx = x / tipW;
    
    // Leading edge is relatively straight or slightly curved back
    // Trailing edge is deeply notched
    
    // Check if point is inside fluke shape
    // Simple logic: 
    // If we map to a 2D plane (x, v)
    // x range [-1, 1] * currentW
    
    // Let's model thickness
    // Peduncle is thick, flukes are thin
    const thickBase = 3.0;
    const thickTip = 0.2;
    const thickness = thickBase * (1-v) + thickTip * v;
    
    // Fluke specific shape masking
    // If v > 0.2, we are in fluke territory
    // Notch logic:
    // Center (x=0) length is shorter than tips
    
    // Re-calculate z based on x for notch effect
    // Tips are further back
    const notch = Math.abs(nx) * 5; 
    // But we are generating by z...
    // Let's generate by parametric surface instead
    
    // RESTART Loop for parametric surface approach
}

// Clear arrays and use parametric approach for tail
// We'll append to existing arrays
const tailBaseZ = -35;

for (let i = 0; i < 6000; i++) {
    const u = (Math.random() - 0.5) * 2; // -1 to 1 (Width)
    const v = Math.random(); // 0 to 1 (Length)
    
    // Shape Params
    const span = 22;
    const length = 12;
    
    // X position
    // Non-linear distribution to focus on edges? No, uniform is fine
    const x = u * span;
    const absX = Math.abs(x);
    const normX = absX / span; // 0 to 1
    
    // Z position
    // Leading edge sweeps back
    const leadSweep = Math.pow(normX, 2) * 4;
    
    // Trailing edge shape (Notch)
    // Center is indented
    // Basic chord length decreases towards tips? 
    // Actually whale tail is:
    // Center: thick, medium chord
    // Mid-span: max chord
    // Tip: zero chord
    
    // Chord length function of span
    // Parabolic arc?
    const chord = 8 * Math.sqrt(1 - normX) * (0.8 + 0.2*Math.sin(normX*Math.PI*2));
    
    // Z coordinate
    // v goes from 0 (leading) to 1 (trailing)
    const zLocal = -leadSweep - (v * chord);
    const z = tailBaseZ + zLocal;
    
    // Y Thickness
    // Thick at center root, thin at edges
    const rootThick = 3.0;
    const tipThick = 0.1;
    // Radial falloff from (0,0)
    const dist = Math.sqrt(normX*normX + v*v*0.5);
    const yMax = rootThick * Math.exp(-dist * 3) + 0.2;
    
    const y = (Math.random() - 0.5) * yMax;
    
    // Density Control
    // More dots at edges
    if (Math.random() > 0.8 || v > 0.9 || v < 0.1) {
         // Keep
    } else if (Math.random() < 0.5) {
        continue; // discard some inner points
    }
    
    addPoint(x, y, z, 0.6 + v*0.4, 1.2);
}


geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
geometry.setAttribute('size', new THREE.Float32BufferAttribute(sizes, 1));

// Enhanced particle texture for better glow
function getTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    
    // Create a more sophisticated glow texture
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.1, 'rgba(200, 230, 255, 0.9)');
    grad.addColorStop(0.3, 'rgba(100, 180, 255, 0.7)');
    grad.addColorStop(0.6, 'rgba(50, 120, 200, 0.4)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(canvas);
}

const material = new THREE.PointsMaterial({
    size: 0.4,
    vertexColors: true,
    map: getTexture(),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    opacity: 0.9,
    sizeAttenuation: true
});

const whale = new THREE.Points(geometry, material);
scene.add(whale);

// 4. Animation
const clock = new THREE.Clock();

function animate() {
    requestAnimationFrame(animate);
    
    const time = clock.getElapsedTime();
    const dt = time - lastTime;
    lastTime = time;
    
    const pos = geometry.attributes.position.array;
    const count = pos.length / 3;
    
    for(let i = 0; i < count; i++) {
        const idx = i * 3;
        const ox = originalPositions[idx];
        const oy = originalPositions[idx+1];
        const oz = originalPositions[idx+2];
        
        // --- 1. Fin Animation (Rigid Flapping) ---
        // Apply fin movement in LOCAL space (relative to body), BEFORE spine deformation
        
        let pX = ox;
        let pY = oy;
        let pZ = oz;
        
        // Use particleTypes array to strictly separate body from fin
        const isFinParticle = particleTypes[i] === 1;
        
        if (isFinParticle) {
            const side = ox > 0 ? 1 : -1;
            // Shoulder Pivot
            const pivX = 7 * side;
            const pivY = -3;
            const pivZ = 12;
            
            // Weight: 0 at body connection, 1 at fin tip
            // Prevents tearing at the root
            const distFromPivot = Math.abs(ox - pivX);
            let weight = Math.min(1.0, distFromPivot / 4.0); // Transition over 4 units
            if (distFromPivot < 0.5) weight = 0; // Lock root
            
            if (weight > 0.01) {
                // Vector from pivot
                let dx = ox - pivX;
                let dy = oy - pivY;
                let dz = oz - pivZ;
                
                // Flapping motion
                const flapPhase = time * 0.8; 
                const flapAngle = (Math.sin(flapPhase) * 0.25 - 0.1) * weight
                
                // Rotate around Z axis (Roll)
                const cosF = Math.cos(flapAngle * side);
                const sinF = Math.sin(flapAngle * side);
                
                const dx1 = dx * cosF - dy * sinF;
                const dy1 = dx * sinF + dy * cosF;
                
                // Add slight drag
                const dist = Math.sqrt(dx*dx + dz*dz);
                const dragAngle = Math.sin(flapPhase - 0.5) * 0.06 * (dist/20) * weight
                
                const cosD = Math.cos(dragAngle);
                const sinD = Math.sin(dragAngle);
                
                const dy2 = dy1 * cosD - dz * sinD;
                const dz2 = dy1 * sinD + dz * cosD;
                
                // Update local position
                pX = pivX + dx1;
                pY = pivY + dy2;
                pZ = pivZ + dz2;
            }
        }

        // --- 2. Spine Body Wave ---
        // CRITICAL: Use ORIGINAL oz for phase calculation to ensure continuity
        // If we use pZ (modified by fin), neighbor particles get out of sync -> cracks.
        
        // Z range is approx -45 (tail tip) to 35 (head)
        const spineL = (35 - oz) / 75; // Use oz!
        
        // Amplitude envelope
        const baseAmp = Math.pow(Math.max(0, spineL), 2.2) * 4.8;
        const speedMag = whaleVel.length();
        const tailBoost = Math.min(1.2, speedMag * 25);
        const amp = baseAmp * (1 + tailBoost * Math.pow(spineL, 1.25)) + 1.1 * Math.pow(spineL, 2.0);
        
        const k = 0.08; 
        const w = 1.2  
        const phase = oz * k + time * w; // Use oz!
        
        // Spine Displacement
        const spineY = Math.sin(phase) * amp;
        
        // Spine Rotation
        let dAmp_dz = 0;
        if (spineL > 0.01) {
            dAmp_dz = -2.2 * amp / (75 * spineL);
        }
        
        const sinP = Math.sin(phase);
        const cosP = Math.cos(phase);
        const slope = dAmp_dz * sinP + amp * k * cosP;
        
        const spineAngle = Math.atan(slope);
        
        // Apply Spine Transform to the (potentially fin-moved) point
        // Rotate (pY, pZ_local) around spine center
        // Center of rotation in local space is (0, 0, oz)
        // But we are at pZ. 
        // We need to rotate the vector (0, pY, pZ - oz) + (0, spineY, oz) ?
        
        // Simpler approach:
        // Treat pY as vertical offset from spine.
        // Treat (pZ - oz) as longitudinal offset from slice.
        
        // Relative coords to the "spine bone" at oz
        const relY = pY; 
        const relZ = pZ - oz; // This accounts for fin moving forward/back
        
        // Rotate around X axis (Pitch)
        const cosA = Math.cos(-spineAngle);
        const sinA = Math.sin(-spineAngle);
        
        const ny = relY * cosA - relZ * sinA;
        const nz = relY * sinA + relZ * cosA;
        
        // Final position = SpinePos + RotatedOffset
        // SpinePos = (0, spineY, oz)
        
        pos[idx] = pX; // X usually rigid
        pos[idx+1] = spineY + ny;
        pos[idx+2] = oz + nz; // Add to oz basis
    }
    
    geometry.attributes.position.needsUpdate = true;
    
    if (hasHand) {
        filteredHand.lerp(handTarget, 0.04);
    } else {
        filteredHand.lerp(new THREE.Vector3(0, 0, 0), 0.02);
    }
    const targetPos = new THREE.Vector3(filteredHand.x, filteredHand.y, filteredHand.z - 28);
    const toTarget = new THREE.Vector3().copy(targetPos).sub(whale.position);
    const dist = toTarget.length();
    if (dist < followCfg.deadband) {
        whaleVel.multiplyScalar(0.9);
    } else {
        const accel = toTarget.clone().multiplyScalar(followCfg.kp).sub(whaleVel.clone().multiplyScalar(followCfg.kd));
        const aLen = accel.length();
        if (aLen > followCfg.maxAccel) accel.multiplyScalar(followCfg.maxAccel / aLen);
        whaleVel.add(accel);
        const vLen = whaleVel.length();
        if (vLen > followCfg.maxSpeed) whaleVel.multiplyScalar(followCfg.maxSpeed / vLen);
    }
    whale.position.add(whaleVel);
    const lookVec = new THREE.Vector3().copy(filteredHand).sub(whale.position);
    const hz = Math.sqrt(lookVec.x * lookVec.x + lookVec.z * lookVec.z);
    const yawDesired = Math.atan2(lookVec.x, lookVec.z);
    const pitchDesired = Math.atan2(lookVec.y, hz);
    let dyaw = Math.atan2(Math.sin(yawDesired - yawState), Math.cos(yawDesired - yawState));
    let dpitch = Math.atan2(Math.sin(pitchDesired - pitchState), Math.cos(pitchDesired - pitchState));
    if (Math.abs(dyaw) > followCfg.yawRate) dyaw = Math.sign(dyaw) * followCfg.yawRate;
    if (Math.abs(dpitch) > followCfg.pitchRate) dpitch = Math.sign(dpitch) * followCfg.pitchRate;
    yawState += dyaw;
    pitchState += dpitch;
    whale.quaternion.setFromEuler(new THREE.Euler(pitchState, yawState, 0, 'YXZ'));
    
    const forward = new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(pitchState, yawState, 0, 'YXZ')).normalize();
    const toCam = new THREE.Vector3().copy(camera.position).sub(whale.position).normalize();
    const facing = forward.dot(toCam);
    const threshold = 0.6;
    if (facing >= threshold) {
        notFacingTimer = 0;
    } else {
        notFacingTimer += dt;
    }
    if (notFacingTimer > 5.0) {
        const hzCam = Math.sqrt(toCam.x * toCam.x + toCam.z * toCam.z);
        const yawCam = Math.atan2(toCam.x, toCam.z);
        const pitchCam = Math.atan2(toCam.y, hzCam);
        let dYawCam = Math.atan2(Math.sin(yawCam - yawState), Math.cos(yawCam - yawState));
        let dPitchCam = Math.atan2(Math.sin(pitchCam - pitchState), Math.cos(pitchCam - pitchState));
        const yawStep = followCfg.yawRate * 0.6;
        const pitchStep = followCfg.pitchRate * 0.6;
        if (Math.abs(dYawCam) > yawStep) dYawCam = Math.sign(dYawCam) * yawStep;
        if (Math.abs(dPitchCam) > pitchStep) dPitchCam = Math.sign(dPitchCam) * pitchStep;
        yawState += dYawCam;
        pitchState += dPitchCam;
        whale.quaternion.setFromEuler(new THREE.Euler(pitchState, yawState, 0, 'YXZ'));
    }

    // Camera tracks the whale but allows user orbit
    controls.target.lerp(whale.position, 0.1);
    controls.update();
    // renderer.render(scene, camera); // Use composer instead
    composer.render();
}

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
});

animate();
