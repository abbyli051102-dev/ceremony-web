const cardURL = n => Number(n) === 18 ? "https://res.cloudinary.com/sfogid4w/image/upload/v1796747982/card18.webp" : `https://res.cloudinary.com/sfogid4w/image/upload/card${n}.webp`;
// Warm reward images in the background, with limited concurrent requests.
const rewardImageCache = new Map();
function warmRewardImage(url) {
    if (rewardImageCache.has(url)) return rewardImageCache.get(url).ready;
    const img = new Image();
    img.fetchPriority = 'low';
    const ready = new Promise(resolve => {
        img.onload = () => { if (img.decode) img.decode().catch(() => {}).then(resolve); else resolve(); };
        img.onerror = () => { rewardImageCache.delete(url); resolve(); };
    });
    rewardImageCache.set(url, { img, ready });
    img.src = url;
    return ready;
}
async function preloadRewards() {
    const urls = ['pack.webp', 'pack-white.webp', 'pack-orange.webp', 'pack-green.webp']
        .map(name => 'https://res.cloudinary.com/sfogid4w/image/upload/' + name)
        .concat(Array.from({ length: 20 }, (_, i) => cardURL(i + 1)));
    for (let i = 0; i < urls.length; i += 3) {
        await Promise.all(urls.slice(i, i + 3).map(warmRewardImage));
    }
}
window.addEventListener('load', () => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(preloadRewards, { timeout: 1500 });
    else setTimeout(preloadRewards, 300);
}, { once: true });
// Progress exists only for the lifetime of this page.
const runStorage = new Map();
const progressStorage = { getItem: key => runStorage.get(key) ?? null, setItem: (key, value) => runStorage.set(key, String(value)) };
const $ = id => document.getElementById(id), c = $('world'), g = c.getContext('2d'), W = 1200, H = 720;
let mode = 'home', score = 0, lives = 3, paused = false, route = 0, clock = 0, last = 0, food = [], held = null, spawn = 0, gesture = 'none', prevGesture = 'none', hx = 600, hy = 360, head = 0, base = null, nodReady = true, models = {}, video = $('cam'), ready = false, prevVideo = -1, transition = null;
const imgs = {};
for (const n of ['tomato', 'bg', 'camp', 'soup', 'pepper', 'corn', 'potato', 'cabbage', 'eggplant', 'mushroom', 'avocado', 'greens', 'beef', 'chicken', 'cauliflower',]) {
    imgs[n] = new Image();
    imgs[n].src = `https://res.cloudinary.com/sfogid4w/image/upload/${n}.webp`;
}
const fresh = ['pepper', 'corn', 'potato', 'cabbage', 'eggplant', 'mushroom', 'avocado', 'greens', 'beef', 'chicken', 'tomato', 'cauliflower'];
const rnd = (a, b) => a + Math.random() * (b - a), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
let bgm;
let audio, muted = false, beat = 0;
function tone(n, d = .3, v = .035) {
    if (!audio || muted)
        return;
    let o = audio.createOscillator(), a = audio.createGain(), t = audio.currentTime;
    o.frequency.value = 440 * 2 ** ((n - 69) / 12);
    a.gain.setValueAtTime(.001, t);
    a.gain.exponentialRampToValueAtTime(v, t + .03);
    a.gain.exponentialRampToValueAtTime(.001, t + d);
    o.connect(a).connect(audio.destination);
    o.start();
    o.stop(t + d + .02);
}
// Original, gentle instrumental loops for the three additional game types.
const stageMusic = {
    forest: { bpm: 88, wave: 'sine', melody: [72, 76, 79, 76, 74, 77, 81, 77, 71, 74, 79, 74, 72, 76, 79, 84], bass: [48, 50, 55, 48] },
    sort: { bpm: 108, wave: 'triangle', melody: [76, 79, 81, 79, 74, 77, 79, 77, 72, 76, 79, 76, 74, 79, 77, 74], bass: [48, 50, 48, 55] },
    checking: { bpm: 116, wave: 'sine', melody: [79, 76, 79, 84, 81, 77, 74, 77, 76, 72, 76, 79, 74, 77, 79, 74], bass: [48, 50, 48, 55] }
};
let musicBus, musicScene = '', musicStep = 0, nextMusicNote = 0;
function playMusicNote(note, start, duration, volume, wave) {
    const oscillator = audio.createOscillator();
    const envelope = audio.createGain();
    oscillator.type = wave;
    oscillator.frequency.value = 440 * 2 ** ((note - 69) / 12);
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(volume, start + 0.025);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(envelope).connect(musicBus);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
}
function syncMusic() {
    if (!bgm || !audio) return;
    const scene = stageMusic[mode] ? mode : 'original';
    const changed = scene !== musicScene;
    if (changed) {
        musicScene = scene;
        musicStep = 0;
        nextMusicNote = audio.currentTime + 0.06;
    }
    bgm.muted = muted;
    if (scene === 'original' && !muted) {
        if (bgm.paused) bgm.play().catch(() => {});
    } else if (!bgm.paused) {
        bgm.pause();
    }
    if (musicBus) {
        musicBus.gain.setTargetAtTime(!muted && scene !== 'original' ? 0.65 : 0, audio.currentTime, 0.04);
    }
}
function scheduleStageMusic() {
    if (!audio || !musicBus || audio.state !== 'running') return;
    syncMusic();
    const track = stageMusic[musicScene];
    if (!track || muted) {
        nextMusicNote = audio.currentTime + 0.06;
        return;
    }
    const stepTime = 30 / track.bpm;
    if (nextMusicNote < audio.currentTime) nextMusicNote = audio.currentTime + 0.03;
    while (nextMusicNote < audio.currentTime + 0.12) {
        const i = musicStep % track.melody.length;
        playMusicNote(track.melody[i], nextMusicNote, stepTime * 1.45, 0.075, track.wave);
        if (i % 4 === 0) {
            playMusicNote(track.bass[Math.floor(i / 4)], nextMusicNote, stepTime * 3.5, 0.045, 'sine');
        }
        musicStep++;
        nextMusicNote += stepTime;
    }
}
function music() {
    if (!audio) {
        audio = new AudioContext();
        musicBus = audio.createGain();
        musicBus.gain.value = 0;
        musicBus.connect(audio.destination);
        setInterval(scheduleStageMusic, 50);
    }
    audio.resume().catch(() => {});
    if (!bgm) {
        bgm = new Audio('https://res.cloudinary.com/sfogid4w/video/upload/v1796795024/bgm_1.mp3');
        bgm.loop = true;
        bgm.volume = 0.65;
    }
    syncMusic();
}
$('music').onclick = () => {
    muted = !muted;
    music();
    $('music').textContent = muted ? '♫ ×' : '♫';
};
$('pause').onclick = () => {
    paused = !paused;
    $('pause').textContent = paused ? '▶' : 'Ⅱ';
};
function panel(html, actions = []) {
    $('overlay').innerHTML = html;
    actions.forEach(([id, fn]) => $(id).onclick = fn);
}
function clear() {
    $('overlay').innerHTML = '';
}
function home() {
    mode = 'home';
    panel('<small> A FOOD RESCUE ADVENTURE / 01</small><h1>SECOND<br>CHANCE<br>BITES.</h1><p>食物拯救计划 · 小番茄逃生记</p><nav><button id="start">START　→</button><button id="camera">开启摄像头</button></nav>', [['start', () => {
                music();
                camera();
                roll('intro', () => intro());
            }], ['camera', camera]]);
}
function roll(next, fn) {
    clear();
    mode = 'roll';
    transition = { t: 0, next, fn };
}
function intro() {
    mode = 'intro';
    panel('<small>PROLOGUE / 被遗忘的食物</small><h2>嘿！我是小番茄。</h2><p>我长得不够圆，却依然新鲜。这里的门快要关上了……你能帮我跳过危险，找到出去的路吗？</p><button id="go">帮助番茄 →</button>', [['go', startJump]]);
}
let player, platforms, camY = 0, keys = {};
function startJump() {
    mode = 'jump';
    clear();
    lives = 3;
    score = 0;
    camY = 0;
    player = { x: 600, y: 620, vy: 0, ground: true, platform: 0 };
    platforms = Array.from({ length: 13 }, (_, i) => ({ x: 600 + Math.sin(i * 1.7) * 160, y: 650 - i * 115, w: i === 12 ? 230 : 190 }));
    $('hint').textContent = '点头跳跃 · 左右倾头移动 / 键盘方向键与空格备用';
    base = null;
}
function jump() {
    if (mode === 'jump' && player.ground && !paused) {
        player.vy = -590;
        player.ground = false;
        tone(76);
    }
}
function fork(n) {
    mode = 'fork' + n;
    let names = n === 3 ? ['腐坏仓库', '遗忘厨房', '危险冷库'] : ['最后的检验站', '最后的运输线'];
    panel(`<small>CHOOSE YOUR PATH</small><h2>${n === 3 ? '三扇门，三种危险' : '出口就在前方'}</h2><p>小番茄必须选择一条路继续前进。</p><nav>${names.map((x, i) => `<button id="r${i}">${x} →</button>`).join('')}</nav>`, names.map((_, i) => ['r' + i, () => {
            route = i;
            roll(n === 3 ? 'sort' : 'quick', () => startFood(n === 3 ? 'sort' : 'quick'));
        }]));
}
function startFood(m) {
    mode = m;
    score = 0;
    lives = 3;
    food = [];
    held = null;
    spawn = 0;
    prevGesture = gesture;
    activeHand = null;
    candidate = 'none';
    stableFrames = 0;
    handFrames = [];
    sortTracks.clear();
    sortVisualTracks.clear();
    sortElapsed = 0;
    potX = 600;
    potDir = 1;
    clear();
    $('hint').textContent = m === 'sort' ? '握拳抓取 · 张掌释放新鲜食材到移动汤锅 · 变质食材拖至两侧丢弃' : '剪刀手收集新鲜食材 · 张掌放行坏食物和炸弹（V / B 键备用）';
}
function award(ok, bomb = false, points = 100) {
    if (ok) {
        score += points;
        tone(84);
    }
    else {
        if (bomb)
            score = Math.max(0, score - 300);
        else
            lives--;
        tone(43);
    }
    if (lives <= 0) {
        fail();
    }
    else if (score >= (mode === 'sort' ? 1500 : 1000) && ['sort', 'quick'].includes(mode)) {
        if (mode === 'sort')
            passed('厨房通关', lottery);
        else
            passed('野炊通关', kitchenStory);
    }
}
let lastGame = 'jump';
function ending() {
    mode = 'ending';
    panel('<small>THE END / A SECOND CHANCE</small><h2>我们终于回家啦！挑战成功！</h2><p>谢谢你帮助我和伙伴们平安回家。每一份仍然安全、新鲜的食物，都值得被珍惜。</p><button id="again">再次冒险</button>', [['again', home]]);
}
function decide(accept) {
    if (mode !== 'quick' || paused || !food.length)
        return;
    let f = food.shift();
    award(accept === !f.bad, accept && f.bomb);
}
const sortTracks = new Map();
const sortVisualTracks = new Map();
function smoothSortLandmarks(p, label, t) {
    const prev = sortVisualTracks.get(label);
    const points = p.map((point, i) => {
        if (!prev || t - prev.t > 320) return { ...point };
        const old = prev.points[i];
        const distance = Math.hypot((point.x - old.x) * W, (point.y - old.y) * H);
        const alpha = distance < 4 ? 0 : distance < 18 ? .18 : distance < 45 ? .4 : .75;
        return { ...point, x: old.x + (point.x - old.x) * alpha, y: old.y + (point.y - old.y) * alpha };
    });
    sortVisualTracks.set(label, { points, t });
    return points;
}
let sortElapsed = 0, potDir = 1, foodId = 0;
function grab(id = 'mouse', x = hx, y = hy) {
    if (mode !== 'sort' || paused || food.some(f => f.owner === id))
        return;
    let f = food.filter(f => !f.owner && Math.hypot(f.x - x, f.y - y) < f.size * (id === 'mouse' ? 1.15 : 1.4)).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    if (f) {
        f.owner = id;
        f.touched = true;
        f.thrown = false;
        f.x = x;
        f.y = y;
    }
}
function moveSort(id, x, y) {
    let f = food.find(f => f.owner === id);
    if (f) {
        f.x = x;
        f.y = y;
    }
}
function release(id = 'mouse', vx = 0, vy = 0) {
    if (typeof id !== 'string')
        id = 'mouse';
    let f = food.find(f => f.owner === id);
    if (!f)
        return;
    f.owner = null;
    f.thrown = true;
    f.vx = clamp(vx * 1.4, -1165, 1165);
    f.vy = Math.max(58, vy);
    classifySort(f);
}
function classifySort(f) {
    if (f.owner || !food.includes(f))
        return false;
    let side = f.touched && f.thrown && (f.x < W * .12 || f.x > W * .88) && f.y > H * .15;
    let soup = (gameType() !== 3 || f.touched && f.thrown) && Math.abs(f.x - potX) < 224 && f.y >= potY + 56 && f.y <= H + f.size;
    if (side || soup) {
        food = food.filter(x => x !== f);
        award(side ? f.bad : !f.bad, false, side ? 150 : 100);
        return true;
    }
    return false;
}
// Match hands by position continuity, not by the detector's array order.
function stableSortFrames(r, t) {
    const raw = r.landmarks.map((p, i) => ({ p, world: r.worldLandmarks?.[i] || p,
        label: (r.handedness || r.handednesses)?.[i]?.[0]?.categoryName }));
    const options = raw.length === 2 ? [['Left','Right'], ['Right','Left']] : [['Left'], ['Right']];
    const cost = ids => ids.reduce((sum, id, i) => {
        const old = sortVisualTracks.get(id), p = raw[i].p[9];
        return sum + (old && t-old.t < 450 ? Math.hypot(p.x-old.points[9].x,p.y-old.points[9].y) : (raw[i].label === id ? 0 : .5));
    }, 0);
    const ids = options.sort((a,b)=>cost(a)-cost(b))[0];
    return raw.map((h,i)=>({label:ids[i], p:smoothSortLandmarks(h.p,ids[i],t), kind:classifyHand(h.world),
        angles:[[5,6,8],[9,10,12],[13,14,16],[17,18,20]].map(([a,b,c])=>fingerAngle(h.world[a],h.world[b],h.world[c]))}));
}
function sortContact(f, p) {
    const ratio = imgs[f.img]?.naturalWidth / imgs[f.img]?.naturalHeight || 1;
    let w = f.size * (ratio > 1 ? 1.22 : 1.05), h = w / ratio;
    if (h > f.size * 1.45) { h = f.size * 1.45; w = h * ratio; }
    return [5,8,9,12,13,16,17,20].some(i => {
        const dx=(1-p[i].x)*W-f.x, dy=p[i].y*H-f.y;
        const c=Math.cos(f.rotation), sn=Math.sin(f.rotation);
        return Math.abs(dx*c+dy*sn)<=w/2 && Math.abs(-dx*sn+dy*c)<=h/2;
    });
}
function trackSort(t) {
    const seen = new Set();
    for (const h of handFrames) {
        if (mode !== 'sort') break;
        const id=h.label, x=(1-h.p[9].x)*W, y=h.p[9].y*H;
        seen.add(id);
        const q=sortTracks.get(id)||{x,y,t,armed:false,closed:false,vx:0,vy:0,openFrames:0};
        const dt=Math.max(.016,(t-q.t)/1000);
        q.vx=.65*q.vx+.35*clamp((x-q.x)/dt,-1400,1400);
        q.vy=.65*q.vy+.35*clamp((y-q.y)/dt,-1400,1400);
        const open=h.angles.filter(a=>a>150).length>=3;
        const closed=h.angles.filter(a=>a<120).length>=3;
        let f=food.find(f=>f.owner===id);
        if (open) {
            if(f) release(id,q.vx,q.vy);
            q.openFrames++;
            if(q.openFrames>=2){q.armed=true;q.closed=false;}
        } else {
            q.openFrames=0;
            if(closed && q.armed && !q.closed){
                q.armed=false; q.closed=true;
                if(!f){
                    f=food.filter(f=>!f.owner && sortContact(f,h.p)).sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0];
                    if(f){f.owner=id;f.touched=true;f.thrown=false;q.ox=f.x-x;q.oy=f.y-y;}
                }
            }
            if(f){
                moveSort(id,x+q.ox,y+q.oy);
                const left=x<W*.12||(x<W*.32&&q.vx< -700);
                const right=x>W*.88||(x>W*.68&&q.vx>700);
                if(left||right){release(id,(left?-1:1)*Math.max(500,Math.abs(q.vx)),q.vy);q.armed=false;}
            }
        }
        Object.assign(q,{x,y,t});sortTracks.set(id,q);
    }
    for(const [id,q] of sortTracks) if(!seen.has(id)&&t-q.t>320){
        const f=food.find(f=>f.owner===id);
        if(f){f.owner=null;f.vx=0;f.vy=58;}
        sortTracks.delete(id);
    }
}
function updateSort(dt) {
    sortElapsed += dt;
    let speed = [95, 165, 250, 350, 465, 600][Math.min(5, Math.floor(sortElapsed / 10))] * W / 1648 * (1 + .12 * tier());
    potX += potDir * speed * dt;
    if (potX > 860) {
        potX = 860;
        potDir = -1;
    }
    if (potX < 340) {
        potX = 340;
        potDir = 1;
    }
    spawn -= dt;
    if (spawn <= 0) {
        food.push({ id: ++foodId, x: rnd(124, W - 124), y: -145, bad: Math.random() < .49, img: fresh[Math.floor(Math.random() * fresh.length)], size: rnd(113, 157), vx: rnd(-29, 29), vy: (rnd(55, 76) + sortElapsed * 2) * (1 + .09 * tier()), rotation: rnd(-.2, .2), spin: rnd(-.5, .5), owner: null, touched: false, thrown: false });
        spawn = Math.max(.47, 2.1 - sortElapsed * .025) * rnd(.75, 1.2) / (1 + .12 * tier());
    }
    for (const f of [...food]) {
        if (mode !== 'sort')
            break;
        if (f.owner) {
            continue;
        }
        f.vy += 91 * dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.rotation += f.spin * dt;
        if (!f.thrown && (f.x < 44 || f.x > W - 44)) {
            f.vx *= -1;
            f.x = clamp(f.x, 44, W - 44);
        }
        if (classifySort(f))
            continue;
        if (f.y > H + f.size) {
            food = food.filter(x => x !== f);
            award(false);
        }
    }
}
function drawSortFood(f) {
    g.save();
    g.translate(f.x, f.y);
    g.rotate(f.rotation);
    let a = imgs[f.img], ratio = a?.naturalWidth / a?.naturalHeight || 1, w = f.size * (ratio > 1 ? 1.22 : 1.05), h = w / ratio;
    if (h > f.size * 1.45) {
        h = f.size * 1.45;
        w = h * ratio;
    }
    if (f.bad)
        g.filter = 'brightness(.57) saturate(.65)';
    image(f.img, -w / 2, -h / 2, w, h);
    g.filter = 'none';
    if (f.bad) {
        g.fillStyle = '#786c58';
        for (let k = 0; k < 4; k++) {
            g.beginPath();
            g.arc(Math.sin(k * 17 + f.id) * w * .28, Math.cos(k * 13 + f.id) * h * .25, 4 + k % 3, 0, 7);
            g.fill();
        }
    }
    g.restore();
}
window.addEventListener('keydown', e => {
    keys[e.code] = true;
    if (e.repeat)
        return;
    if (e.code === 'Space') {
        e.preventDefault();
        jump();
    }
    if (e.code === 'KeyV')
        decide(true);
    if (e.code === 'KeyB')
        decide(false);
});
window.addEventListener('keyup', e => keys[e.code] = false);
function pointer(e) {
    let r = c.getBoundingClientRect(), s = 1;
    hx = (e.clientX - r.left) * W / r.width;
    hy = (e.clientY - r.top) * H / r.height;
}
c.onpointermove = e => {
    pointer(e);
    moveSort("mouse", hx, hy);
};
c.onpointerdown = e => {
    pointer(e);
    grab();
};
window.addEventListener('pointerup', release);
let cameraLoading = false, activeHand = null, lastHandSeen = 0, handFrames = [], handConnections = [], candidate = 'none', stableFrames = 0, lastDetect = 0;
async function camera() {
    if (cameraLoading)
        return;
    cameraLoading = true;
    const status = $('tracking');
    try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
            throw new Error('请使用 Live Server 的 localhost 或 HTTPS 地址');
        if (!video.srcObject?.getVideoTracks().some(t => t.readyState === 'live')) {
            status.textContent = '等待摄像头授权…';
            video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false });
        }
        await video.play();
        if (ready) {
            status.textContent = '摄像头及模型已开启';
            return;
        }
        status.textContent = '摄像头已开启，正在加载模型…';
        const v = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm');
        const fs = await v.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
        const opts = { runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: .5, minHandPresenceConfidence: .5, minTrackingConfidence: .5 };
        const path = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
        if (!models.hand) {
            try {
                models.hand = await v.HandLandmarker.createFromOptions(fs, { ...opts, baseOptions: { modelAssetPath: path, delegate: 'GPU' } });
            }
            catch {
                models.hand = await v.HandLandmarker.createFromOptions(fs, { ...opts, baseOptions: { modelAssetPath: path, delegate: 'CPU' } });
            }
        }
        handConnections = v.HandLandmarker.HAND_CONNECTIONS;
        status.textContent = '手势模型已开启，正在加载姿态模型…';
        if (!models.pose)
            models.pose = await v.FaceLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task', delegate: 'CPU' }, runningMode: 'VIDEO', numFaces: 1, outputFacialTransformationMatrixes: true });
        ready = true;
        status.textContent = 'MediaPipe 已开启';
    }
    catch (e) {
        status.textContent = (video.srcObject ? '摄像头已连接，模型或播放失败：' : '摄像头开启失败：') + e.name + ' ' + e.message;
        console.error(e);
    }
    finally {
        cameraLoading = false;
    }
}
$('retryCamera').onclick = camera;
function fingerAngle(a, b, c) {
    let u = [a.x - b.x, a.y - b.y, a.z - b.z], v = [c.x - b.x, c.y - b.y, c.z - b.z];
    return Math.acos(clamp(u.reduce((n, x, i) => n + x * v[i], 0) / Math.max(1e-8, Math.hypot(...u) * Math.hypot(...v)), -1, 1)) * 180 / Math.PI;
}
function classifyHand(p) {
    let angles = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]].map(([a, b, c]) => fingerAngle(p[a], p[b], p[c]));
    let e = angles.map(a => a > 145), f = angles.map(a => a < 125);
    return e.filter(Boolean).length >= 3 ? 'open' : e[0] && e[1] && f[2] && f[3] ? 'v' : f.filter(Boolean).length >= 3 ? 'fist' : 'none';
}
function detect(t) {
    if (video.readyState < 2 || video.currentTime === prevVideo || paused || t - lastDetect < (mode === 'sort' ? 0 : 30))
        return;
    lastDetect = t;
    prevVideo = video.currentTime;
    try {
        if (mode === 'jump') {
            if (!models.pose)
                return;
            handFrames = [];
            let r = models.pose.detectForVideo(video, t), p = r.faceLandmarks[0];
            if (!p) {
                head = 0;
                return;
            }
            let y = (p[1].y - (p[33].y + p[263].y) / 2) / Math.max(.05, Math.abs(p[33].x - p[263].x));
            head = clamp((.5 - p[1].x) * 6, -1, 1);
            if (base === null)
                base = y;
            if (Math.abs(y - base) > .09 && nodReady) {
                jump();
                nodReady = false;
            }
            if (Math.abs(y - base) < .035)
                nodReady = true;
            let cv = $('cameraBones');
            if (cv.width !== video.videoWidth) cv.width = video.videoWidth;
            if (cv.height !== video.videoHeight) cv.height = video.videoHeight;
            let cx = cv.getContext('2d');
            cx.fillStyle = '#b9ef9b';
            for (let a of p) {
                cx.fillRect(a.x * cv.width, a.y * cv.height, 2, 2);
            }
        }
        else if (['sort', 'quick'].includes(mode)) {
            if (!models.hand)
                return;
            let r = models.hand.detectForVideo(video, t);
            const cv = $('cameraBones');
            if (cv.width !== video.videoWidth) cv.width = video.videoWidth;
            if (cv.height !== video.videoHeight) cv.height = video.videoHeight;
            const cx = cv.getContext('2d');
            cx.clearRect(0, 0, cv.width, cv.height);
            const stableFramesForSort = mode === 'sort' ? stableSortFrames(r,t) : null;
            const visualLandmarks = stableFramesForSort ? stableFramesForSort.map(h=>h.p) : r.landmarks;
            for (const [i, p] of visualLandmarks.entries()) {
                const label = (r.handedness || r.handednesses)?.[i]?.[0]?.categoryName || String(i);
                cx.strokeStyle = '#00ff00';
                cx.lineWidth = 3;
                for (const e of handConnections) {
                    const a = p[e.start], b = p[e.end];
                    if (!a || !b)
                        continue;
                    cx.beginPath();
                    cx.moveTo(a.x * cv.width, a.y * cv.height);
                    cx.lineTo(b.x * cv.width, b.y * cv.height);
                    cx.stroke();
                }
                cx.fillStyle = '#ff0000';
                for (const a of p) {
                    cx.beginPath();
                    cx.arc(a.x * cv.width, a.y * cv.height, 3, 0, Math.PI * 2);
                    cx.fill();
                }
            }
            handFrames = stableFramesForSort || r.landmarks.map((p, i) => ({ p: visualLandmarks[i], label: (r.handedness || r.handednesses)?.[i]?.[0]?.categoryName || String(i), kind: classifyHand(r.worldLandmarks?.[i] || p), angles: [[5,6,8],[9,10,12],[13,14,16],[17,18,20]].map(([a,b,c]) => { const q = r.worldLandmarks?.[i] || p; return fingerAngle(q[a],q[b],q[c]); }) }));
            if (mode === 'sort') {
                trackSort(t);
                $('tracking').textContent = `MediaPipe · ${handFrames.length} 手`;
                return;
            }
            let h = handFrames.find(h => h.label === activeHand);
            if (!h && !held)
                h = handFrames.find(h => h.kind === 'fist' || h.kind === 'v' || h.kind === 'open') || handFrames[0];
            if (!h) {
                if (t - lastHandSeen > 220) {
                    held = null;
                    activeHand = null;
                    gesture = prevGesture = candidate = 'none';
                    stableFrames = 0;
                }
                return;
            }
            lastHandSeen = t;
            activeHand = h.label;
            hx = (1 - h.p[9].x) * W;
            hy = h.p[9].y * H;
            if (h.kind === candidate)
                stableFrames++;
            else {
                candidate = h.kind;
                stableFrames = 1;
            }
            if (stableFrames >= 2) {
                gesture = candidate;
                if (mode === 'sort') {
                    if (gesture === 'fist')
                        grab();
                    if (gesture === 'open')
                        release();
                }
                else if (gesture !== prevGesture) {
                    if (gesture === 'v')
                        decide(true);
                    if (gesture === 'open')
                        decide(false);
                }
                prevGesture = gesture;
            }
            $('tracking').textContent = `MediaPipe · ${handFrames.length} 手 · ${{ fist: '握拳', open: '张掌', v: '剪刀手', none: '等待手势' }[gesture]}`;
        }
        else
            handFrames = [];
    }
    catch (e) {
        console.error(e);
    }
}
function drawTracking() {
    if (!['sort', 'quick'].includes(mode) || !models.hand)
        return;
    for (const h of handFrames) {
        g.strokeStyle = h.label === 'Left' ? '#39b8ff' : '#ff994a';
        g.fillStyle = g.strokeStyle;
        g.lineWidth = 3;
        for (const edge of handConnections) {
            let a = h.p[edge.start], b = h.p[edge.end];
            if (!a || !b)
                continue;
            g.beginPath();
            g.moveTo((1 - a.x) * W, a.y * H);
            g.lineTo((1 - b.x) * W, b.y * H);
            g.stroke();
        }
        for (const p of h.p) {
            g.beginPath();
            g.arc((1 - p.x) * W, p.y * H, 4, 0, Math.PI * 2);
            g.fill();
        }
    }
}
let potX = 600, potY = 520;
function update(dt) {
    if (paused)
        return;
    clock += dt;
    if (mode === 'roll') {
        transition.t += dt;
        if (transition.t > 2) {
            let fn = transition.fn;
            transition = null;
            fn();
        }
        return;
    }
    if (mode === 'jump') {
        lastGame = mode;
        let p = player;
        p.x = clamp(p.x + (keys.ArrowLeft ? -1 : keys.ArrowRight ? 1 : head) * 300 * dt, 40, 1160);
        if (p.ground) {
            let q = platforms[p.platform];
            if (Math.abs(p.x - q.x) > q.w / 2 + 15)
                p.ground = false;
        }
        if (!p.ground) {
            let old = p.y;
            p.vy += 950 * dt;
            p.y += p.vy * dt;
            if (p.vy > 0)
                for (let i = 0; i < platforms.length; i++) {
                    let q = platforms[i];
                    if (old <= q.y - 30 && p.y >= q.y - 30 && Math.abs(p.x - q.x) < q.w / 2 + 15) {
                        p.y = q.y - 30;
                        p.vy = 0;
                        p.ground = true;
                        p.platform = i;
                        score = Math.max(score, i * 100);
                        if (i === 12) {
                            passed('草坪通关', campStory);
                            return;
                        }
                        break;
                    }
                }
        }
        camY = Math.min(camY, p.y - 330);
        if (p.y - camY > H + 70) {
            lives--;
            if (lives <= 0) {
                fail();
            }
            else {
                let q = platforms[p.platform];
                p.x = q.x;
                p.y = q.y - 30;
                p.vy = 0;
                p.ground = true;
            }
        }
    }
    if (mode === 'sort') {
        lastGame = mode;
        updateSort(dt);
        return;
    }
    if (mode === 'quick') {
        lastGame = mode;
        potX = 600 + Math.sin(clock * (.8 + route * .4)) * 280;
        spawn -= dt;
        if (spawn <= 0 && (mode === 'sort' || !food.length)) {
            let bad = Math.random() < .32, bomb = false;
            food.push({ x: mode === 'sort' ? rnd(310, 890) : 600, y: mode === 'sort' ? -40 : 270, bad, bomb, img: fresh[Math.floor(Math.random() * fresh.length)], age: 0 });
            spawn = mode === 'sort' ? 1.4 - route * .25 : .5;
        }
        for (let f of [...food]) {
            if (f === held) {
                f.x = hx;
                f.y = hy;
                continue;
            }
            f.age += dt;
            if (mode === 'sort') {
                f.y += (100 + route * 65) * dt;
                if (route === 1)
                    f.x += Math.sin(clock * 3 + f.age) * 65 * dt;
                if (f.y > potY && f.y < potY + 100 && Math.abs(f.x - potX) < 150) {
                    food = food.filter(x => x !== f);
                    award(!f.bad);
                    if (mode !== 'sort')
                        break;
                    continue;
                }
                if (f.y > 760) {
                    food = food.filter(x => x !== f);
                    award(false);
                    if (mode !== 'sort')
                        break;
                }
            }
            else if (f.age > 60) {
                food.shift();
                award(false);
                break;
            }
        }
    }
}
function rect(x, y, w, h, color, r = 0) {
    g.fillStyle = color;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fill();
}
function text(s, x, y, size = 24, color = '#f9e9c9') {
    g.fillStyle = color;
    g.font = `${size}px Georgia, Microsoft YaHei`;
    g.textAlign = 'center';
    g.fillText(s, x, y);
}
function image(n, x, y, w, h) {
    let a = imgs[n];
    if (a?.complete && a.naturalWidth)
        g.drawImage(a, x, y, w, h);
}
function tomato(x, y, r = 42, rot = 0) {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    image('tomato', -r, -r, r * 2, r * 2);
    g.restore();
    g.fillStyle = '#fff4d8';
    g.beginPath();
    g.arc(x - 9, y + 2, 3, 0, 7);
    g.arc(x + 9, y + 2, 3, 0, 7);
    g.fill();
}
function door(x, y, open = 0) {
    rect(x - 83, y - 210, 166, 220, '#d6b77a', 75);
    rect(x - 70, y - 197, 140, 207, '#100e20', 65);
    g.save();
    g.translate(x - 68, y - 195);
    g.scale(1 - open * .95, 1);
    rect(0, 0, 136, 205, '#614538', 60);
    rect(13, 45, 110, 142, '#4a3435', 8);
    rect(108, 110, 8, 8, '#f4d38c', 4);
    g.restore();
}
function room() {
    if (mode === 'intro' || (mode === 'roll' && ['intro', 'ending'].includes(transition.next))) {
        image('camp', 0, 0, W, H);
        door(900, 530, 1);
        tomato(mode === 'roll' ? (transition.next === 'ending' ? 480 + transition.t * 210 : 900 - transition.t * 210) : 900, 550, 48, mode === 'roll' ? transition.t * 7 : 0);
        return;
    }
    image('bg', 0, 0, W, H);
    rect(0, 0, W, H, '#17162cbb');
    let grad = g.createRadialGradient(900, 360, 20, 900, 360, 400);
    grad.addColorStop(0, '#f9d6a17a');
    grad.addColorStop(1, '#10112600');
    rect(0, 0, W, H, grad);
    for (let i = 0; i < 25; i++) {
        let x = (i * 137) % 1200, y = (i * 83) % 500;
        text('✦', x, y, 12 + 5 * Math.sin(clock + i), '#e8d1a477');
    }
    door(900, 530, mode === 'roll' ? clamp(transition.t * 2, 0, 1) : mode === 'intro' || mode === 'ending' ? 1 : 0);
    if (mode === 'roll')
        tomato(900 - transition.t * 210, 550, 45, transition.t * 7);
    else if (mode === 'intro' || mode === 'ending')
        tomato(900, 550, 50, Math.sin(clock) * .1);
    else if (mode.startsWith('fork')) {
        for (let i = 0; i < (mode === 'fork3' ? 3 : 2); i++)
            door(670 + i * 180, 500);
        tomato(820, 590);
    }
}
function draw() {
    g.clearRect(0, 0, W, H);
    if (mode === 'jump') {
        image('camp', 0, 0, W, H);
        rect(0, 0, W, H, '#eee5d355');
        g.strokeStyle = '#c9bda944';
        for (let x = 0; x < W; x += 24) {
            g.beginPath();
            g.moveTo(x, 0);
            g.lineTo(x, H);
            g.stroke();
        }
        for (let y = 0; y < H; y += 24) {
            g.beginPath();
            g.moveTo(0, y);
            g.lineTo(W, y);
            g.stroke();
        }
        for (let q of platforms) {
            let y = q.y - camY;
            rect(q.x - q.w / 2, y, q.w, 18, '#506b4a', 9);
            rect(q.x - q.w / 2 + 5, y + 2, q.w - 10, 5, '#a5b88b', 3);
        }
        let q = platforms[12];
        door(q.x, q.y - camY);
        tomato(player.x, player.y - camY, 33, player.x * .01);
        text('向上逃生 / ' + player.platform + '/12', 600, 90, 24, '#4b5445');
    }
    else if (mode === 'sort' || mode === 'quick') {
        image(route === 1 ? 'bg' : 'camp', 0, 0, W, H);
        rect(0, 0, W, H, '#18213599');
        if (mode === 'sort') {
            image('soup', potX - 320, potY, 640, 240);
            text('← 丢弃', 80, 230, 20);
            text('丢弃 →', 1120, 230, 20);
            for (let f of food)
                drawSortFood(f);
            g.strokeStyle = '#f8e6a9';
            g.beginPath();
            g.arc(hx, hy, 20, 0, 7);
            g.stroke();
        }
        else {
            rect(410, 125, 380, 440, '#f6e8ce', 24);
            let f = food[0];
            if (f) {
                if (f.bomb)
                    text('💣', 600, 320, 110, '#222');
                else
                    image(f.img, 460, 190, 280, 280);
                rect(450, 510, 300 * Math.max(0, 1 - f.age / Math.max(1.5, 3 - route * .6 - score / 2500)), 8, '#71845c', 4);
            }
            text('✌ 收集', 240, 390, 36);
            text('✋ 放行', 960, 390, 36);
        }
    }
    else
        room();
    $('hud').textContent = ['jump', 'sort', 'quick'].includes(mode) ? `${score} 分　${'♥'.repeat(Math.max(0, lives))}` : '';
    if (paused)
        text('PAUSED', 600, 360, 56);
}
function frame(t) {
    requestAnimationFrame(frame);
    let dt = Math.min(.035, (t - last) / 1000 || 0);
    last = t;
    detect(t);
    update(dt);
    draw();
    drawTracking();
}
// Storybook edition: reuse the original two-hand sorting physics.
for (let i = 1; i <= 12; i++) {
    imgs['scene' + i] = new Image();
    imgs['scene' + i].src = `https://res.cloudinary.com/sfogid4w/image/upload/scene${i}.webp`;
}
let scene = 1, remaining = 60, storyTimer = 0, storyIndex = 0, storyRun = false, spoiled = 0;
const oldJump = startJump, oldFood = startFood, oldUpdate = update, oldAward = award;
function showScene(n) {
    scene = n;
    clear();
    $('hint').textContent = '';
}
function hotspot(id, label, x, y, w, h, fn) {
    let b = document.createElement('button');
    b.id = id;
    b.className = 'hotspot';
    b.setAttribute('aria-label', label);
    Object.assign(b.style, { left: x + '%', top: y + '%', width: w + '%', height: h + '%' });
    $('overlay').append(b);
    b.onclick = fn;
}
home = function () {
    mode = 'home';
    paused = false;
    storyRun = false;
    showScene(1);
    hotspot('start', 'START', 18, 49, 13, 7, () => {
        music();
        camera();
        storyRun = false;
        startJump();
    });
    hotspot('collection', '收集物', 18, 56, 13, 6, collection);
    hotspot('settings', '游戏设置', 18, 61, 13, 6, () => {
        music();
        camera();
    });
    hotspot('exit', '退出', 20, 66, 10, 5, () => {
        if (video.srcObject)
            video.srcObject.getTracks().forEach(t => t.stop());
        $('tracking').textContent = '摄像头已关闭';
        muted = true;
        syncMusic();
    });
};
function pumpkin() {
    storyRun = false;
    mode = 'story';
    showScene(6);
    hotspot('go', '开始游戏', 49, 46, 10, 6, startJump);
}
function campStory() {
    mode = 'story';
    showScene(10);
    panel('<div class="dialog">香喷喷的菜：我可以用香气送你回家！先帮我辨别十份食材吧。 <button id="go">开始游戏</button></div>', [['go', () => startFood('quick')]]);
}
function kitchenStory() {
    mode = 'story';
    showScene(12);
    panel('<div class="dialog">大锅汤：帮我收集新鲜食材，把变质食材甩到两边，就能回家啦！ <button id="go">开始游戏</button></div>', [['go', () => startFood('sort')]]);
}
function passed(title, next) {
    mode = 'passed';
    clear();
    panel(`<div class="shade"><button class="pass" id="continue">${title}<small>点击继续 · Click to continue</small></button></div>`, [['continue', next]]);
}
// Keep original scrolling jump engine with thirteen reachable branches.
startJump = function () {
    oldJump();
    scene = 7;
    remaining = 60;
    paused = false;
};
startFood = function (m) {
    oldFood(m);
    scene = m === 'quick' ? 11 : 12;
    remaining = 60;
    spoiled = 0;
    paused = false;
    prevGesture = 'none';
};
function fail() {
    let m = lastGame;
    mode = 'fail';
    panel('<div class="shade"><div class="dialog center">再试一次吧！<button id="retry">重新开始本关</button><button id="home">返回首页</button></div></div>', [['retry', () => m === 'jump' ? home() : startFood(m)], ['home', home]]);
}
update = function (dt) {
    if (paused)
        return;
    if (mode === 'story' && storyRun) {
        storyTimer += dt;
        if (storyTimer >= 2.5) {
            storyTimer = 0;
            storyIndex++;
            if (storyIndex === 6)
                pumpkin();
            else
                showScene(storyIndex);
        }
        return;
    }
    if (['jump', 'quick', 'sort'].includes(mode)) {
        remaining -= dt;
        if (remaining <= 0) {
            fail();
            return;
        }
    }
    oldUpdate(dt);
};
award = function (ok, bomb = false, points = 100) {
    if (mode === 'sort' && ok && points === 150)
        spoiled++;
    oldAward(ok, bomb, points);
};
function hudWidth(label, value, min = 82) {
    g.font = 'italic bold 16px Georgia';
    const lw = g.measureText(label).width;
    g.font = 'italic bold 43px Georgia';
    return Math.max(min, Math.ceil(Math.max(lw, g.measureText(String(value)).width) + 28));
}
function hudBox(label, value, x, y, w = 112) {
    rect(x, y, w, 82, '#ffffed', 23);
    g.textAlign = 'left';
    g.fillStyle = '#405c43';
    g.font = 'italic bold 16px Georgia';
    g.fillText(label, x + 14, y + 22);
    g.font = 'italic bold 43px Georgia';
    g.fillText(value, x + 14, y + 65);
}
function branch(q) {
    let y = q.y - camY;
    g.strokeStyle = '#574a2b';
    g.lineWidth = 9;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(q.x - q.w / 2, y + 8);
    g.quadraticCurveTo(q.x, y - 9, q.x + q.w / 2, y);
    g.stroke();
    g.lineWidth = 4;
    g.strokeStyle = '#a18c52';
    g.stroke();
    g.beginPath();
    g.moveTo(q.x - q.w * .3, y);
    g.lineTo(q.x - q.w * .4, y - 19);
    g.stroke();
}
let cards = JSON.parse(progressStorage.getItem('rescueCards') || '[]'), outfits = JSON.parse(progressStorage.getItem('rescueOutfits') || '[]'), wear = progressStorage.getItem('rescueWear') || '';
if (progressStorage.getItem('rescueCardVersion') !== 'original20') {
    cards = [...new Set(cards.filter(n => Number.isInteger(n) && n >= 1 && n <= 21 && n !== 3).map(n => n > 3 ? n - 1 : n))];
    progressStorage.setItem('rescueCards', JSON.stringify(cards));
    progressStorage.setItem('rescueCardVersion', 'original20');
}
function collection() {
    mode = 'collection';
    panel(`<div class="shade"><div class="album"><h2>番茄的收集册</h2><p>已收集 ${cards.length}/20 · 每5张不同卡片解锁一件衣服</p><div class="cardgrid">${Array.from({ length: 20 }, (_, i) => i + 1).map(i => `<div>${cards.includes(i) ? `<img src="${cardURL(i)}">` : '？'}</div>`).join('')}</div><div id="clothes"></div><button id="back">返回首页</button></div></div>`, [['back', home]]);
    let el = $('clothes');
    ['围巾', '蝴蝶结', '小帽子', '披风'].forEach((n, i) => {
        let b = document.createElement('button');
        b.textContent = n + (outfits.includes(n) ? ' · 穿戴' : ' · 兑换');
        b.disabled = cards.length < (i + 1) * 5;
        b.onclick = () => {
            if (!outfits.includes(n))
                outfits.push(n);
            wear = n;
            progressStorage.setItem('rescueOutfits', JSON.stringify(outfits));
            progressStorage.setItem('rescueWear', wear);
            b.textContent = n + ' · 已穿戴';
        };
        el.append(b);
    });
}
function lottery() {
    mode = 'lottery';
    panel('<div class="shade"><div class="lottery"><h2>幸运菜品</h2><div id="wheel"></div><button id="draw">开始洗牌</button></div></div>', [['draw', () => {
                let b = $('draw');
                b.disabled = true;
                let wheel = $('wheel');
                let pool = Array.from({ length: 20 }, (_, i) => i + 1);
                wheel.innerHTML = pool.slice(0, 12).map((n, i) => `<div class="wheelcard" style="--a:${i * 30}deg">${cardMarkup(n)}</div>`).join('');
                wheel.classList.add('spin');
                setTimeout(() => {
                    let n = pool[Math.floor(Math.random() * pool.length)], isNew = !cards.includes(n);
                    if (isNew)
                        cards.push(n);
                    progressStorage.setItem('rescueCards', JSON.stringify(cards));
                    wheel.classList.remove('spin');
                    wheel.innerHTML = `<div class="winner"><img src="${cardURL(n)}"><p>${isNew ? '新菜品！' : '重复菜品'} · ${cards.length}/20</p></div>`;
                    b.textContent = '带番茄回家';
                    b.disabled = false;
                    b.onclick = ending;
                }, 3000);
            }]]);
}
ending = function () {
    mode = 'ending';
    showScene(1);
    panel('<div class="shade"><div class="dialog center"><h2>番茄终于回家啦！</h2><p>每一份安全新鲜的食物，都值得珍惜。</p><button id="album">收集册与换装</button><button id="again">返回首页</button></div></div>', [['album', collection], ['again', home]]);
};
draw = function () {
    g.clearRect(0, 0, W, H);
    if (mode === 'jump') {
        image('scene7', 0, 0, W, H); // clean background supplied separately below
        image('meadow', 0, 0, W, H);
        for (let q of platforms)
            branch(q);
        let q = platforms[12];
        door(q.x, q.y - camY, 1);
        tomato(player.x, player.y - camY, 33, player.x * .01);
        hudBox('time', Math.ceil(remaining), 1050, 25, 120);
        text('♥'.repeat(lives), 1110, 140, 28, '#405c43');
    }
    else if (mode === 'quick') {
        image('camp', 0, 0, W, H);
        rect(435, 120, 330, 470, '#ffffed', 25);
        text('Food checking', 600, 155, 20, '#405c43');
        let f = food[0];
        if (f) {
            g.save();
            if (f.bad)
                g.filter = 'brightness(.48) saturate(.55)';
            image(f.img, 480, 235, 240, 240);
            g.restore();
        }
        hudBox('time', Math.ceil(remaining), 1050, 25, 120);
        hudBox('correct', score / 100 + '/10', 20, 25, 130);
        text('♥'.repeat(lives), 1110, 140, 28, '#405c43');
        text('✌ 新鲜', 240, 390, 30, '#405c43');
        text('✋ 变质', 960, 390, 30, '#405c43');
    }
    else if (mode === 'sort') {
        image('bg', 0, 0, W, H);
        image('soup', potX - 320, potY, 640, 240);
        for (let f of food)
            drawSortFood(f);
        hudBox('spoiled', spoiled, 15, 16);
        hudBox('time', Math.ceil(remaining), 140, 16);
        hudBox('score', score, 1010, 16, 170);
        text('♥'.repeat(lives), 1100, 130, 28, '#405c43');
    }
    else {
        image('scene' + scene, 0, 0, W, H);
        if (mode === 'passed' && scene === 7)
            image('scene8', 0, 0, W, H);
    }
    $('hud').textContent = '';
    if (paused) {
        rect(0, 0, W, H, '#0008');
        text('PAUSED', 600, 360, 56);
    }
};
imgs.meadow = new Image();
imgs.meadow.src = 'https://res.cloudinary.com/sfogid4w/image/upload/meadow.webp';
home();
requestAnimationFrame(frame);
// Fullscreen menu and dwell navigation.
let selectedLevel = 1, unlocked = Math.max(1, Math.min(24, Number(progressStorage.getItem('rescueLevel')) || 1));
const beginStory = () => {
    music();
    camera();
    storyRun = false;
    startJump();
};
home = function () {
    mode = 'home';
    paused = false;
    storyRun = false;
    showScene(1);
    hotspot('start', 'START', 18, 49, 13, 7, chooseRun);
    hotspot('collection', '收集物', 18, 56, 13, 5, collection);
    hotspot('settings', '游戏设置', 18, 61, 13, 5, settings);
    hotspot('exit', '退出', 20, 66, 10, 5, () => {
        if (video.srcObject)
            video.srcObject.getTracks().forEach(t => t.stop());
        $('tracking').textContent = '摄像头已关闭';
        muted = true;
        syncMusic();
    });
};
function settings() {
    mode = 'settings';
    panel('<div class="shade"><div class="dialog center"><h2>游戏设置</h2><button id="enable">开启摄像头</button><button id="sound">音乐开 / 关</button><button id="back">返回首页</button><p>伸出食指，在按钮上停留3秒即可选择。</p></div></div>', [['enable', () => {
                music();
                camera();
            }], ['sound', () => {
                muted = !muted;
                music();
            }], ['back', home]]);
}
function levelMenu() {
    music();
    camera();
    mode = 'levels';
    paused = false;
    showScene(4);
    panel('<div class="levelwash"></div><button class="levelback" id="back" aria-label="返回首页"><svg viewBox="0 0 48 48" width="55%" height="55%" fill="none" aria-hidden="true"><path d="M29 7 L12 24 L29 41" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg></button><div class="levelgrid">' + Array.from({ length: 24 }, (_, i) => `<button id="level${i + 1}" class="leveltile" ${i + 1 > unlocked ? 'disabled' : ''} aria-label="关卡 ${i + 1}">${String(i + 1).padStart(2, '0')}</button>`).join('') + '</div>', [['back', home]]);
}
const originalEnding = ending;
ending = function () {
    unlocked = Math.min(24, Math.max(unlocked, selectedLevel + 1));
    progressStorage.setItem('rescueLevel', unlocked);
    originalEnding();
};
collection = function () {
    mode = 'collection';
    panel(`<div class="shade"><div class="album"><h2>番茄的收集册</h2><p>已收集 ${cards.length}/20 · 每5张奖励卡片可兑换一件皮肤（重复卡也计入）</p><div class="cardgrid">${Array.from({ length: 20 }, (_, i) => i + 1).map(i => `<div>${cards.includes(i) ? `<img src="${cardURL(i)}">` : '？'}</div>`).join('')}</div><button id="skins">皮肤兑换</button><button id="back">返回首页</button></div></div>`, [['skins', skinMenu], ['back', home]]);
};
const skinNames = ['经典番茄', '礼帽绅士', '美食厨师', '草帽旅人', '猫咪番茄', '兔兔番茄', '蜜蜂番茄', '魔法番茄', '皇冠番茄', '圣诞番茄', '飞行员番茄', '水手番茄'];
const skinPath = i => `https://res.cloudinary.com/sfogid4w/image/upload/skin-${String(i + 1).padStart(2, '0')}.webp`;
let skinCredits = Number(progressStorage.getItem('rescueSkinCredits') ?? cards.length);
const legacySkins = ['围巾', '蝴蝶结', '小帽子', '披风'];
outfits = outfits.map((n, i) => legacySkins.includes(n) ? skinNames[legacySkins.indexOf(n) + 1] : n).filter(n => skinNames.includes(n));
if (!outfits.includes(skinNames[0]))
    outfits.unshift(skinNames[0]);
if (legacySkins.includes(wear))
    wear = skinNames[legacySkins.indexOf(wear) + 1];
if (!outfits.includes(wear))
    wear = skinNames[0];
for (let i = 0; i < skinNames.length; i++) {
    imgs['skin' + i] = new Image();
    imgs['skin' + i].src = skinPath(i);
}
function skinMenu() {
    mode = 'skins';
    panel(`<div class="shade"><div class="album skinAlbum"><h2>番茄衣橱</h2><p>可兑换卡片：${skinCredits} 张 · 每5张兑换一款皮肤</p><div class="skinGrid">${skinNames.map((n, i) => `<div><div class="skinPreview"><img src="${skinPath(i)}" alt="${n}"></div><b>${n}</b><button id="skin${i}" ${wear === n || (!outfits.includes(n) && skinCredits < 5) ? 'disabled' : ''}>${wear === n ? '已穿戴' : outfits.includes(n) ? '穿戴' : '兑换 · 5张'}</button></div>`).join('')}</div><button id="back">返回卡册</button></div></div>`, [['back', collection]]);
    skinNames.forEach((n, i) => {
        $('skin' + i).onclick = () => {
            if (!outfits.includes(n)) {
                if (skinCredits < 5)
                    return;
                skinCredits -= 5;
                outfits.push(n);
            }
            wear = n;
            progressStorage.setItem('rescueSkinCredits', String(skinCredits));
            progressStorage.setItem('rescueOutfits', JSON.stringify(outfits));
            progressStorage.setItem('rescueWear', wear);
            skinMenu();
        };
    });
}
const cursor = document.createElement('div');
cursor.id = 'fingerCursor';
cursor.innerHTML = '<span></span>';
document.body.append(cursor);
let dwellTarget = null, dwellStart = 0, dwellLast = 0, dwellVideo = -1, dwellLocked = false;
function resetDwell() {
    dwellTarget?.classList.remove('dwelling');
    dwellTarget = null;
    cursor.style.display = 'none';
    dwellLocked = false;
}
const originalDetect = detect;
detect = function (t) {
    if (['jump', 'quick', 'sort'].includes(mode) && !paused) {
        resetDwell();
        originalDetect(t);
        return;
    }
    if (!models.hand || video.readyState < 2) {
        resetDwell();
        return;
    }
    if (t - dwellLast < 35)
        return;
    if (video.currentTime === dwellVideo) {
        if (t - dwellLast > 250)
            resetDwell();
        return;
    }
    dwellLast = t;
    dwellVideo = video.currentTime;
    try {
        let r = models.hand.detectForVideo(video, t);
        let p = r.landmarks.find((p, i) => {
            let q = r.worldLandmarks?.[i] || p;
            let a = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]].map(([a, b, c]) => fingerAngle(q[a], q[b], q[c]));
            return a[0] > 145 && a.slice(1).every(v => v < 135);
        });
        if (!p) {
            resetDwell();
            return;
        }
        let x = clamp((1 - p[8].x) * innerWidth, 0, innerWidth - 1), y = clamp(p[8].y * innerHeight, 0, innerHeight - 1);
        cursor.style.display = 'grid';
        cursor.style.left = x + 'px';
        cursor.style.top = y + 'px';
        let b = document.elementFromPoint(x, y)?.closest('button');
        if (!b || b.disabled) {
            resetDwell();
            cursor.style.display = 'grid';
            cursor.style.setProperty('--progress', '0deg');
            return;
        }
        if (b !== dwellTarget) {
            dwellTarget?.classList.remove('dwelling');
            dwellTarget = b;
            dwellStart = t;
            dwellLocked = false;
            b.classList.add('dwelling');
        }
        let progress = Math.min(1, (t - dwellStart) / 3000);
        cursor.style.setProperty('--progress', progress * 360 + 'deg');
        cursor.firstChild.textContent = Math.ceil((1 - progress) * 3) || '✓';
        if (progress === 1 && !dwellLocked) {
            dwellLocked = true;
            b.click();
            resetDwell();
        }
    }
    catch (e) {
        resetDwell();
        console.error(e);
    }
};
const previousTomato = tomato;
tomato = function (x, y, r = 42, rot = 0) {
    let i = skinNames.indexOf(wear), a = imgs['skin' + i];
    if (!a?.complete || !a.naturalWidth) {
        previousTomato(x, y, r, rot);
        return;
    }
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    let w = r * 2.65, h = w * a.naturalHeight / a.naturalWidth;
    g.drawImage(a, -w / 2, -h * .82, w, h);
    g.restore();
};
home();
// Level 01: tomato-only catch and two-card tear-open reward.
let caught = 0, potScale = 1, catchX = 600, catchSpawn = 0, swipe = null, packOpening = false, catchVideo = -1, catchTick = 0, pinchBase = null, pinchScale = 1, fistBase = null;
let level01Target = null, level01Seen = -Infinity;
const previousLevels = levelMenu, previousUpdate = update, previousDraw = draw, previousDetect = detect;
levelMenu = function () {
    previousLevels();
    $('level1').onclick = () => {
        selectedLevel = 1;
        startCatch();
    };
};
function startCatch() {
    mode = 'catch';
    paused = false;
    clear();
    scene = 4;
    remaining = 60;
    caught = 0;
    score = 0;
    lives = 3;
    spoiled = 0;
    food = [];
    catchX = 380;
    level01Target = null;
    level01Seen = -Infinity;
    potScale = 1;
    catchSpawn = 0;
    pinchBase = null;
    fistBase = null;
    packOpening = false;
    $('hint').textContent = '握拳移动汤锅 · 拇指食指开合调整大小 · 收集' + catchGoal() + '个番茄';
}
function catchDraw() {
    image('scene4', 0, 0, W, H);
    let w = 580 * potScale, h = 280 * potScale;
    image('soup', catchX - w / 2, H - h * .82, w, h);
    for (let f of food)
        drawSortFood(f);
    const tomatoValue = caught + '/' + catchGoal(), tw = hudWidth('tomato', tomatoValue);
    hudBox('tomato', tomatoValue, 32, 28, tw);
    hudBox('time', Math.ceil(remaining), 32 + tw + 14, 28, hudWidth('time', Math.ceil(remaining)));
    hudBox('score', score, 1000, 28, 170);
    for (let i = 0; i < 3; i++)
        text('♥', 1030 + i * 52, 145, 42, i < lives ? '#405c43' : '#a8aaa6');
    $('hud').textContent = '';
}
update = function (dt) {
    if (mode !== 'catch') {
        if (mode !== 'pack' && mode !== 'packcards')
            previousUpdate(dt);
        return;
    }
    if (paused)
        return;
    remaining = Math.max(0, remaining - dt);
    if (!remaining) {
        mode = 'catchfail';
        panel('<div class="shade"><div class="dialog center">时间到啦！<button id="retry">重新挑战</button><button id="back">返回关卡</button></div></div>', [['retry', startCatch], ['back', levelMenu]]);
        return;
    }
    if (level01Target !== null && performance.now() - level01Seen < 240 && !keys.ArrowLeft && !keys.ArrowRight) {
        catchX += (level01Target - catchX) * (1 - Math.exp(-55 * dt));
    }
    if (keys.ArrowLeft) {
        level01Target = null;
        fistBase = null;
        catchX -= 500 * dt;
    }
    if (keys.ArrowRight) {
        level01Target = null;
        fistBase = null;
        catchX += 500 * dt;
    }
    catchX = clamp(catchX, 100, W - 100);
    catchSpawn -= dt;
    if (catchSpawn <= 0) {
        let img = Math.random() < (.65 - .035 * tier()) ? 'tomato' : ['pepper', 'potato', 'cabbage', 'eggplant', 'avocado', 'greens'][Math.floor(Math.random() * 6)];
        food.push({ img, x: rnd(70, W - 70), y: -65, size: rnd(80, 110), vy: rnd(145, 210) * (1 + .10 * tier()), rotation: 0, bad: false });
        catchSpawn = .48 / (1 + .10 * tier());
    }
    let lip = H - 280 * potScale * .82 + 55 * potScale;
    for (let f of [...food]) {
        let old = f.y;
        f.y += f.vy * dt;
        if (old < lip && f.y >= lip && Math.abs(f.x - catchX) < 220 * potScale) {
            food = food.filter(x => x !== f);
            if (f.img === 'tomato') {
                caught++;
                score += 350;
                tone(84);
                if (caught >= catchGoal()) {
                    showPack();
                    break;
                }
            }
            else {
                lives--;
                tone(43);
                if (lives <= 0) {
                    mode = 'catchfail';
                    panel('<div class="shade"><div class="dialog center">生命用完啦！<button id="retry">重新挑战</button><button id="back">返回关卡</button></div></div>', [['retry', startCatch], ['back', levelMenu]]);
                    break;
                }
            }
        }
        else if (f.y > H + 100)
            food = food.filter(x => x !== f);
    }
};
draw = function () {
    if (['catch', 'pack', 'packcards', 'catchfail'].includes(mode)) {
        g.clearRect(0, 0, W, H);
        catchDraw();
        return;
    }
    previousDraw();
};
function showPack() {
    unlocked = Math.min(24, Math.max(unlocked, selectedLevel + 1));
    progressStorage.setItem('rescueLevel', String(unlocked));
    mode = 'pack';
    $('hint').textContent = '';
    swipe = null;
    packOpening = false;
    panel('<div class="shade packshade"><div class="packbody" id="packbody"><img src="https://res.cloudinary.com/sfogid4w/image/upload/' + (gameType() === 4 ? 'pack-green.webp' : gameType() === 3 ? 'pack-orange.webp' : gameType() === 2 ? 'pack-white.webp' : 'pack.webp') + '" class="packbottom"><img src="https://res.cloudinary.com/sfogid4w/image/upload/' + (gameType() === 4 ? 'pack-green.webp' : gameType() === 3 ? 'pack-orange.webp' : gameType() === 2 ? 'pack-white.webp' : 'pack.webp') + ('" class="packtop"><div class="tearline"></div><svg class="ribbonFan" viewBox="0 0 1000 600" preserveAspectRatio="none"><path class="ribbon" style="--delay:0.00s" d="M 487.5 600 Q 4' +
        '79.3 575.0 453.1 550.0 Q 426.9 525.0 418.8 500.0 Q 410.6 475.0 384.4 450.0 Q 358.2 425.0 350.0 400.0 Q 341.8 375.0 315.6 350.0 Q 289.4 325.0 281.2 300.0 Q 273.1 275.0 246.9 250.0 Q' +
        ' 220.7 225.0 212.5 200.0 Q 204.3 175.0 178.1 150.0 Q 151.9 125.0 143.8 100.0 Q 135.6 75.0 109.4 50.0 Q 83.2 25.0 75.0 0.0" stroke="#ff527e" fill="none" stroke-width="8" pathLength=' +
        '"1"/><path class="ribbon" style="--delay:0.00s" d="M 492.5 600 Q 484.4 575.0 458.4 550.0 Q 432.3 525.0 424.2 500.0 Q 416.2 475.0 390.1 450.0 Q 364.1 425.0 356.0 400.0 Q 347.9 375.0' +
        ' 321.9 350.0 Q 295.8 325.0 287.8 300.0 Q 279.7 275.0 253.6 250.0 Q 227.6 225.0 219.5 200.0 Q 211.4 175.0 185.4 150.0 Q 159.3 125.0 151.2 100.0 Q 143.2 75.0 117.1 50.0 Q 91.1 25.0 8' +
        '3.0 0.0" stroke="#ffab35" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.00s" d="M 497.5 600 Q 489.6 575.0 463.6 550.0 Q 437.7 525.0 429.8 500.0' +
        ' Q 421.8 475.0 395.9 450.0 Q 369.9 425.0 362.0 400.0 Q 354.1 375.0 328.1 350.0 Q 302.2 325.0 294.2 300.0 Q 286.3 275.0 260.4 250.0 Q 234.4 225.0 226.5 200.0 Q 218.6 175.0 192.6 150' +
        '.0 Q 166.7 125.0 158.8 100.0 Q 150.8 75.0 124.9 50.0 Q 98.9 25.0 91.0 0.0" stroke="#f8e44c" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.00s" ' +
        'd="M 502.5 600 Q 494.7 575.0 468.9 550.0 Q 443.1 525.0 435.2 500.0 Q 427.4 475.0 401.6 450.0 Q 375.8 425.0 368.0 400.0 Q 360.2 375.0 334.4 350.0 Q 308.6 325.0 300.8 300.0 Q 292.9 2' +
        '75.0 267.1 250.0 Q 241.3 225.0 233.5 200.0 Q 225.7 175.0 199.9 150.0 Q 174.1 125.0 166.2 100.0 Q 158.4 75.0 132.6 50.0 Q 106.8 25.0 99.0 0.0" stroke="#66d98a" fill="none" stroke-wi' +
        'dth="8" pathLength="1"/><path class="ribbon" style="--delay:0.00s" d="M 507.5 600 Q 499.8 575.0 474.1 550.0 Q 448.4 525.0 440.8 500.0 Q 433.1 475.0 407.4 450.0 Q 381.7 425.0 374.0 ' +
        '400.0 Q 366.3 375.0 340.6 350.0 Q 314.9 325.0 307.2 300.0 Q 299.6 275.0 273.9 250.0 Q 248.2 225.0 240.5 200.0 Q 232.8 175.0 207.1 150.0 Q 181.4 125.0 173.8 100.0 Q 166.1 75.0 140.4' +
        ' 50.0 Q 114.7 25.0 107.0 0.0" stroke="#45c9ee" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.00s" d="M 512.5 600 Q 504.9 575.0 479.4 550.0 Q 45' +
        '3.8 525.0 446.2 500.0 Q 438.7 475.0 413.1 450.0 Q 387.6 425.0 380.0 400.0 Q 372.4 375.0 346.9 350.0 Q 321.3 325.0 313.8 300.0 Q 306.2 275.0 280.6 250.0 Q 255.1 225.0 247.5 200.0 Q ' +
        '239.9 175.0 214.4 150.0 Q 188.8 125.0 181.2 100.0 Q 173.7 75.0 148.1 50.0 Q 122.6 25.0 115.0 0.0" stroke="#7765ef" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon"' +
        ' style="--delay:0.07s" d="M 487.5 600 Q 484.9 575.0 464.4 550.0 Q 443.8 525.0 441.2 500.0 Q 438.7 475.0 418.1 450.0 Q 397.6 425.0 395.0 400.0 Q 392.4 375.0 371.9 350.0 Q 351.3 325.' +
        '0 348.8 300.0 Q 346.2 275.0 325.6 250.0 Q 305.1 225.0 302.5 200.0 Q 299.9 175.0 279.4 150.0 Q 258.8 125.0 256.2 100.0 Q 253.7 75.0 233.1 50.0 Q 212.6 25.0 210.0 0.0" stroke="#ff527' +
        'e" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.07s" d="M 492.5 600 Q 490.1 575.0 469.6 550.0 Q 449.2 525.0 446.8 500.0 Q 444.3 475.0 423.9 45' +
        '0.0 Q 403.4 425.0 401.0 400.0 Q 398.6 375.0 378.1 350.0 Q 357.7 325.0 355.2 300.0 Q 352.8 275.0 332.4 250.0 Q 311.9 225.0 309.5 200.0 Q 307.1 175.0 286.6 150.0 Q 266.2 125.0 263.8 ' +
        '100.0 Q 261.3 75.0 240.9 50.0 Q 220.4 25.0 218.0 0.0" stroke="#ffab35" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.07s" d="M 497.5 600 Q 495.' +
        '2 575.0 474.9 550.0 Q 454.6 525.0 452.2 500.0 Q 449.9 475.0 429.6 450.0 Q 409.3 425.0 407.0 400.0 Q 404.7 375.0 384.4 350.0 Q 364.1 325.0 361.8 300.0 Q 359.4 275.0 339.1 250.0 Q 31' +
        '8.8 225.0 316.5 200.0 Q 314.2 175.0 293.9 150.0 Q 273.6 125.0 271.2 100.0 Q 268.9 75.0 248.6 50.0 Q 228.3 25.0 226.0 0.0" stroke="#f8e44c" fill="none" stroke-width="8" pathLength="' +
        '1"/><path class="ribbon" style="--delay:0.07s" d="M 502.5 600 Q 500.3 575.0 480.1 550.0 Q 459.9 525.0 457.8 500.0 Q 455.6 475.0 435.4 450.0 Q 415.2 425.0 413.0 400.0 Q 410.8 375.0 ' +
        '390.6 350.0 Q 370.4 325.0 368.2 300.0 Q 366.1 275.0 345.9 250.0 Q 325.7 225.0 323.5 200.0 Q 321.3 175.0 301.1 150.0 Q 280.9 125.0 278.8 100.0 Q 276.6 75.0 256.4 50.0 Q 236.2 25.0 2' +
        '34.0 0.0" stroke="#66d98a" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.07s" d="M 507.5 600 Q 505.4 575.0 485.4 550.0 Q 465.3 525.0 463.2 500.' +
        '0 Q 461.2 475.0 441.1 450.0 Q 421.1 425.0 419.0 400.0 Q 416.9 375.0 396.9 350.0 Q 376.8 325.0 374.8 300.0 Q 372.7 275.0 352.6 250.0 Q 332.6 225.0 330.5 200.0 Q 328.4 175.0 308.4 15' +
        '0.0 Q 288.3 125.0 286.2 100.0 Q 284.2 75.0 264.1 50.0 Q 244.1 25.0 242.0 0.0" stroke="#45c9ee" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.07' +
        's" d="M 512.5 600 Q 510.6 575.0 490.6 550.0 Q 470.7 525.0 468.8 500.0 Q 466.8 475.0 446.9 450.0 Q 426.9 425.0 425.0 400.0 Q 423.1 375.0 403.1 350.0 Q 383.2 325.0 381.2 300.0 Q 379.' +
        '3 275.0 359.4 250.0 Q 339.4 225.0 337.5 200.0 Q 335.6 175.0 315.6 150.0 Q 295.7 125.0 293.8 100.0 Q 291.8 75.0 271.9 50.0 Q 251.9 25.0 250.0 0.0" stroke="#7765ef" fill="none" strok' +
        'e-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.14s" d="M 487.5 600 Q 490.6 575.0 475.6 550.0 Q 460.7 525.0 463.8 500.0 Q 466.8 475.0 451.9 450.0 Q 436.9 425.0 44' +
        '0.0 400.0 Q 443.1 375.0 428.1 350.0 Q 413.2 325.0 416.2 300.0 Q 419.3 275.0 404.4 250.0 Q 389.4 225.0 392.5 200.0 Q 395.6 175.0 380.6 150.0 Q 365.7 125.0 368.8 100.0 Q 371.8 75.0 3' +
        '56.9 50.0 Q 341.9 25.0 345.0 0.0" stroke="#ff527e" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.14s" d="M 492.5 600 Q 495.7 575.0 480.9 550.0 ' +
        'Q 466.1 525.0 469.2 500.0 Q 472.4 475.0 457.6 450.0 Q 442.8 425.0 446.0 400.0 Q 449.2 375.0 434.4 350.0 Q 419.6 325.0 422.8 300.0 Q 425.9 275.0 411.1 250.0 Q 396.3 225.0 399.5 200.' +
        '0 Q 402.7 175.0 387.9 150.0 Q 373.1 125.0 376.2 100.0 Q 379.4 75.0 364.6 50.0 Q 349.8 25.0 353.0 0.0" stroke="#ffab35" fill="none" stroke-width="8" pathLength="1"/><path class="rib' +
        'bon" style="--delay:0.14s" d="M 497.5 600 Q 500.8 575.0 486.1 550.0 Q 471.4 525.0 474.8 500.0 Q 478.1 475.0 463.4 450.0 Q 448.7 425.0 452.0 400.0 Q 455.3 375.0 440.6 350.0 Q 425.9 ' +
        '325.0 429.2 300.0 Q 432.6 275.0 417.9 250.0 Q 403.2 225.0 406.5 200.0 Q 409.8 175.0 395.1 150.0 Q 380.4 125.0 383.8 100.0 Q 387.1 75.0 372.4 50.0 Q 357.7 25.0 361.0 0.0" stroke="#f' +
        '8e44c" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.14s" d="M 502.5 600 Q 505.9 575.0 491.4 550.0 Q 476.8 525.0 480.2 500.0 Q 483.7 475.0 469.' +
        '1 450.0 Q 454.6 425.0 458.0 400.0 Q 461.4 375.0 446.9 350.0 Q 432.3 325.0 435.8 300.0 Q 439.2 275.0 424.6 250.0 Q 410.1 225.0 413.5 200.0 Q 416.9 175.0 402.4 150.0 Q 387.8 125.0 39' +
        '1.2 100.0 Q 394.7 75.0 380.1 50.0 Q 365.6 25.0 369.0 0.0" stroke="#66d98a" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.14s" d="M 507.5 600 Q ' +
        '511.1 575.0 496.6 550.0 Q 482.2 525.0 485.8 500.0 Q 489.3 475.0 474.9 450.0 Q 460.4 425.0 464.0 400.0 Q 467.6 375.0 453.1 350.0 Q 438.7 325.0 442.2 300.0 Q 445.8 275.0 431.4 250.0 ' +
        'Q 416.9 225.0 420.5 200.0 Q 424.1 175.0 409.6 150.0 Q 395.2 125.0 398.8 100.0 Q 402.3 75.0 387.9 50.0 Q 373.4 25.0 377.0 0.0" stroke="#45c9ee" fill="none" stroke-width="8" pathLeng' +
        'th="1"/><path class="ribbon" style="--delay:0.14s" d="M 512.5 600 Q 516.2 575.0 501.9 550.0 Q 487.6 525.0 491.2 500.0 Q 494.9 475.0 480.6 450.0 Q 466.3 425.0 470.0 400.0 Q 473.7 37' +
        '5.0 459.4 350.0 Q 445.1 325.0 448.8 300.0 Q 452.4 275.0 438.1 250.0 Q 423.8 225.0 427.5 200.0 Q 431.2 175.0 416.9 150.0 Q 402.6 125.0 406.2 100.0 Q 409.9 75.0 395.6 50.0 Q 381.3 25' +
        '.0 385.0 0.0" stroke="#7765ef" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.21s" d="M 487.5 600 Q 496.2 575.0 486.9 550.0 Q 477.6 525.0 486.2 ' +
        '500.0 Q 494.9 475.0 485.6 450.0 Q 476.3 425.0 485.0 400.0 Q 493.7 375.0 484.4 350.0 Q 475.1 325.0 483.8 300.0 Q 492.4 275.0 483.1 250.0 Q 473.8 225.0 482.5 200.0 Q 491.2 175.0 481.' +
        '9 150.0 Q 472.6 125.0 481.2 100.0 Q 489.9 75.0 480.6 50.0 Q 471.3 25.0 480.0 0.0" stroke="#ff527e" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:' +
        '0.21s" d="M 492.5 600 Q 501.3 575.0 492.1 550.0 Q 482.9 525.0 491.8 500.0 Q 500.6 475.0 491.4 450.0 Q 482.2 425.0 491.0 400.0 Q 499.8 375.0 490.6 350.0 Q 481.4 325.0 490.2 300.0 Q ' +
        '499.1 275.0 489.9 250.0 Q 480.7 225.0 489.5 200.0 Q 498.3 175.0 489.1 150.0 Q 479.9 125.0 488.8 100.0 Q 497.6 75.0 488.4 50.0 Q 479.2 25.0 488.0 0.0" stroke="#ffab35" fill="none" s' +
        'troke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.21s" d="M 497.5 600 Q 506.4 575.0 497.4 550.0 Q 488.3 525.0 497.2 500.0 Q 506.2 475.0 497.1 450.0 Q 488.1 425.' +
        '0 497.0 400.0 Q 505.9 375.0 496.9 350.0 Q 487.8 325.0 496.8 300.0 Q 505.7 275.0 496.6 250.0 Q 487.6 225.0 496.5 200.0 Q 505.4 175.0 496.4 150.0 Q 487.3 125.0 496.2 100.0 Q 505.2 75' +
        '.0 496.1 50.0 Q 487.1 25.0 496.0 0.0" stroke="#f8e44c" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.21s" d="M 502.5 600 Q 511.6 575.0 502.6 55' +
        '0.0 Q 493.7 525.0 502.8 500.0 Q 511.8 475.0 502.9 450.0 Q 493.9 425.0 503.0 400.0 Q 512.1 375.0 503.1 350.0 Q 494.2 325.0 503.2 300.0 Q 512.3 275.0 503.4 250.0 Q 494.4 225.0 503.5 ' +
        '200.0 Q 512.6 175.0 503.6 150.0 Q 494.7 125.0 503.8 100.0 Q 512.8 75.0 503.9 50.0 Q 494.9 25.0 504.0 0.0" stroke="#66d98a" fill="none" stroke-width="8" pathLength="1"/><path class=' +
        '"ribbon" style="--delay:0.21s" d="M 507.5 600 Q 516.7 575.0 507.9 550.0 Q 499.1 525.0 508.2 500.0 Q 517.4 475.0 508.6 450.0 Q 499.8 425.0 509.0 400.0 Q 518.2 375.0 509.4 350.0 Q 50' +
        '0.6 325.0 509.8 300.0 Q 518.9 275.0 510.1 250.0 Q 501.3 225.0 510.5 200.0 Q 519.7 175.0 510.9 150.0 Q 502.1 125.0 511.2 100.0 Q 520.4 75.0 511.6 50.0 Q 502.8 25.0 512.0 0.0" stroke' +
        '="#45c9ee" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.21s" d="M 512.5 600 Q 521.8 575.0 513.1 550.0 Q 504.4 525.0 513.8 500.0 Q 523.1 475.0 ' +
        '514.4 450.0 Q 505.7 425.0 515.0 400.0 Q 524.3 375.0 515.6 350.0 Q 506.9 325.0 516.2 300.0 Q 525.6 275.0 516.9 250.0 Q 508.2 225.0 517.5 200.0 Q 526.8 175.0 518.1 150.0 Q 509.4 125.' +
        '0 518.8 100.0 Q 528.1 75.0 519.4 50.0 Q 510.7 25.0 520.0 0.0" stroke="#7765ef" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.28s" d="M 487.5 60' +
        '0 Q 501.8 575.0 498.1 550.0 Q 494.4 525.0 508.8 500.0 Q 523.1 475.0 519.4 450.0 Q 515.7 425.0 530.0 400.0 Q 544.3 375.0 540.6 350.0 Q 536.9 325.0 551.2 300.0 Q 565.6 275.0 561.9 25' +
        '0.0 Q 558.2 225.0 572.5 200.0 Q 586.8 175.0 583.1 150.0 Q 579.4 125.0 593.8 100.0 Q 608.1 75.0 604.4 50.0 Q 600.7 25.0 615.0 0.0" stroke="#ff527e" fill="none" stroke-width="8" path' +
        'Length="1"/><path class="ribbon" style="--delay:0.28s" d="M 492.5 600 Q 506.9 575.0 503.4 550.0 Q 499.8 525.0 514.2 500.0 Q 528.7 475.0 525.1 450.0 Q 521.6 425.0 536.0 400.0 Q 550.' +
        '4 375.0 546.9 350.0 Q 543.3 325.0 557.8 300.0 Q 572.2 275.0 568.6 250.0 Q 565.1 225.0 579.5 200.0 Q 593.9 175.0 590.4 150.0 Q 586.8 125.0 601.2 100.0 Q 615.7 75.0 612.1 50.0 Q 608.' +
        '6 25.0 623.0 0.0" stroke="#ffab35" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.28s" d="M 497.5 600 Q 512.1 575.0 508.6 550.0 Q 505.2 525.0 51' +
        '9.8 500.0 Q 534.3 475.0 530.9 450.0 Q 527.4 425.0 542.0 400.0 Q 556.6 375.0 553.1 350.0 Q 549.7 325.0 564.2 300.0 Q 578.8 275.0 575.4 250.0 Q 571.9 225.0 586.5 200.0 Q 601.1 175.0 ' +
        '597.6 150.0 Q 594.2 125.0 608.8 100.0 Q 623.3 75.0 619.9 50.0 Q 616.4 25.0 631.0 0.0" stroke="#f8e44c" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--de' +
        'lay:0.28s" d="M 502.5 600 Q 517.2 575.0 513.9 550.0 Q 510.6 525.0 525.2 500.0 Q 539.9 475.0 536.6 450.0 Q 533.3 425.0 548.0 400.0 Q 562.7 375.0 559.4 350.0 Q 556.1 325.0 570.8 300.' +
        '0 Q 585.4 275.0 582.1 250.0 Q 578.8 225.0 593.5 200.0 Q 608.2 175.0 604.9 150.0 Q 601.6 125.0 616.2 100.0 Q 630.9 75.0 627.6 50.0 Q 624.3 25.0 639.0 0.0" stroke="#66d98a" fill="non' +
        'e" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.28s" d="M 507.5 600 Q 522.3 575.0 519.1 550.0 Q 515.9 525.0 530.8 500.0 Q 545.6 475.0 542.4 450.0 Q 539.2 ' +
        '425.0 554.0 400.0 Q 568.8 375.0 565.6 350.0 Q 562.4 325.0 577.2 300.0 Q 592.1 275.0 588.9 250.0 Q 585.7 225.0 600.5 200.0 Q 615.3 175.0 612.1 150.0 Q 608.9 125.0 623.8 100.0 Q 638.' +
        '6 75.0 635.4 50.0 Q 632.2 25.0 647.0 0.0" stroke="#45c9ee" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.28s" d="M 512.5 600 Q 527.4 575.0 524.' +
        '4 550.0 Q 521.3 525.0 536.2 500.0 Q 551.2 475.0 548.1 450.0 Q 545.1 425.0 560.0 400.0 Q 574.9 375.0 571.9 350.0 Q 568.8 325.0 583.8 300.0 Q 598.7 275.0 595.6 250.0 Q 592.6 225.0 60' +
        '7.5 200.0 Q 622.4 175.0 619.4 150.0 Q 616.3 125.0 631.2 100.0 Q 646.2 75.0 643.1 50.0 Q 640.1 25.0 655.0 0.0" stroke="#7765ef" fill="none" stroke-width="8" pathLength="1"/><path cl' +
        'ass="ribbon" style="--delay:0.35s" d="M 487.5 600 Q 507.4 575.0 509.4 550.0 Q 511.3 525.0 531.2 500.0 Q 551.2 475.0 553.1 450.0 Q 555.1 425.0 575.0 400.0 Q 594.9 375.0 596.9 350.0 ' +
        'Q 598.8 325.0 618.8 300.0 Q 638.7 275.0 640.6 250.0 Q 642.6 225.0 662.5 200.0 Q 682.4 175.0 684.4 150.0 Q 686.3 125.0 706.2 100.0 Q 726.2 75.0 728.1 50.0 Q 730.1 25.0 750.0 0.0" st' +
        'roke="#ff527e" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.35s" d="M 492.5 600 Q 512.6 575.0 514.6 550.0 Q 516.7 525.0 536.8 500.0 Q 556.8 47' +
        '5.0 558.9 450.0 Q 560.9 425.0 581.0 400.0 Q 601.1 375.0 603.1 350.0 Q 605.2 325.0 625.2 300.0 Q 645.3 275.0 647.4 250.0 Q 649.4 225.0 669.5 200.0 Q 689.6 175.0 691.6 150.0 Q 693.7 ' +
        '125.0 713.8 100.0 Q 733.8 75.0 735.9 50.0 Q 737.9 25.0 758.0 0.0" stroke="#ffab35" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.35s" d="M 497.' +
        '5 600 Q 517.7 575.0 519.9 550.0 Q 522.1 525.0 542.2 500.0 Q 562.4 475.0 564.6 450.0 Q 566.8 425.0 587.0 400.0 Q 607.2 375.0 609.4 350.0 Q 611.6 325.0 631.8 300.0 Q 651.9 275.0 654.' +
        '1 250.0 Q 656.3 225.0 676.5 200.0 Q 696.7 175.0 698.9 150.0 Q 701.1 125.0 721.2 100.0 Q 741.4 75.0 743.6 50.0 Q 745.8 25.0 766.0 0.0" stroke="#f8e44c" fill="none" stroke-width="8" ' +
        'pathLength="1"/><path class="ribbon" style="--delay:0.35s" d="M 502.5 600 Q 522.8 575.0 525.1 550.0 Q 527.4 525.0 547.8 500.0 Q 568.1 475.0 570.4 450.0 Q 572.7 425.0 593.0 400.0 Q ' +
        '613.3 375.0 615.6 350.0 Q 617.9 325.0 638.2 300.0 Q 658.6 275.0 660.9 250.0 Q 663.2 225.0 683.5 200.0 Q 703.8 175.0 706.1 150.0 Q 708.4 125.0 728.8 100.0 Q 749.1 75.0 751.4 50.0 Q ' +
        '753.7 25.0 774.0 0.0" stroke="#66d98a" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.35s" d="M 507.5 600 Q 527.9 575.0 530.4 550.0 Q 532.8 525.' +
        '0 553.2 500.0 Q 573.7 475.0 576.1 450.0 Q 578.6 425.0 599.0 400.0 Q 619.4 375.0 621.9 350.0 Q 624.3 325.0 644.8 300.0 Q 665.2 275.0 667.6 250.0 Q 670.1 225.0 690.5 200.0 Q 710.9 17' +
        '5.0 713.4 150.0 Q 715.8 125.0 736.2 100.0 Q 756.7 75.0 759.1 50.0 Q 761.6 25.0 782.0 0.0" stroke="#45c9ee" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="' +
        '--delay:0.35s" d="M 512.5 600 Q 533.1 575.0 535.6 550.0 Q 538.2 525.0 558.8 500.0 Q 579.3 475.0 581.9 450.0 Q 584.4 425.0 605.0 400.0 Q 625.6 375.0 628.1 350.0 Q 630.7 325.0 651.2 ' +
        '300.0 Q 671.8 275.0 674.4 250.0 Q 676.9 225.0 697.5 200.0 Q 718.1 175.0 720.6 150.0 Q 723.2 125.0 743.8 100.0 Q 764.3 75.0 766.9 50.0 Q 769.4 25.0 790.0 0.0" stroke="#7765ef" fill=' +
        '"none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.42s" d="M 487.5 600 Q 513.1 575.0 520.6 550.0 Q 528.2 525.0 553.8 500.0 Q 579.3 475.0 586.9 450.0 Q 59' +
        '4.4 425.0 620.0 400.0 Q 645.6 375.0 653.1 350.0 Q 660.7 325.0 686.2 300.0 Q 711.8 275.0 719.4 250.0 Q 726.9 225.0 752.5 200.0 Q 778.1 175.0 785.6 150.0 Q 793.2 125.0 818.8 100.0 Q ' +
        '844.3 75.0 851.9 50.0 Q 859.4 25.0 885.0 0.0" stroke="#ff527e" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.42s" d="M 492.5 600 Q 518.2 575.0 ' +
        '525.9 550.0 Q 533.6 525.0 559.2 500.0 Q 584.9 475.0 592.6 450.0 Q 600.3 425.0 626.0 400.0 Q 651.7 375.0 659.4 350.0 Q 667.1 325.0 692.8 300.0 Q 718.4 275.0 726.1 250.0 Q 733.8 225.' +
        '0 759.5 200.0 Q 785.2 175.0 792.9 150.0 Q 800.6 125.0 826.2 100.0 Q 851.9 75.0 859.6 50.0 Q 867.3 25.0 893.0 0.0" stroke="#ffab35" fill="none" stroke-width="8" pathLength="1"/><pat' +
        'h class="ribbon" style="--delay:0.42s" d="M 497.5 600 Q 523.3 575.0 531.1 550.0 Q 538.9 525.0 564.8 500.0 Q 590.6 475.0 598.4 450.0 Q 606.2 425.0 632.0 400.0 Q 657.8 375.0 665.6 35' +
        '0.0 Q 673.4 325.0 699.2 300.0 Q 725.1 275.0 732.9 250.0 Q 740.7 225.0 766.5 200.0 Q 792.3 175.0 800.1 150.0 Q 807.9 125.0 833.8 100.0 Q 859.6 75.0 867.4 50.0 Q 875.2 25.0 901.0 0.0' +
        '" stroke="#f8e44c" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.42s" d="M 502.5 600 Q 528.4 575.0 536.4 550.0 Q 544.3 525.0 570.2 500.0 Q 596.' +
        '2 475.0 604.1 450.0 Q 612.1 425.0 638.0 400.0 Q 663.9 375.0 671.9 350.0 Q 679.8 325.0 705.8 300.0 Q 731.7 275.0 739.6 250.0 Q 747.6 225.0 773.5 200.0 Q 799.4 175.0 807.4 150.0 Q 81' +
        '5.3 125.0 841.2 100.0 Q 867.2 75.0 875.1 50.0 Q 883.1 25.0 909.0 0.0" stroke="#66d98a" fill="none" stroke-width="8" pathLength="1"/><path class="ribbon" style="--delay:0.42s" d="M ' +
        '507.5 600 Q 533.6 575.0 541.6 550.0 Q 549.7 525.0 575.8 500.0 Q 601.8 475.0 609.9 450.0 Q 617.9 425.0 644.0 400.0 Q 670.1 375.0 678.1 350.0 Q 686.2 325.0 712.2 300.0 Q 738.3 275.0 ' +
        '746.4 250.0 Q 754.4 225.0 780.5 200.0 Q 806.6 175.0 814.6 150.0 Q 822.7 125.0 848.8 100.0 Q 874.8 75.0 882.9 50.0 Q 890.9 25.0 917.0 0.0" stroke="#45c9ee" fill="none" stroke-width=' +
        '"8" pathLength="1"/><path class="ribbon" style="--delay:0.42s" d="M 512.5 600 Q 538.7 575.0 546.9 550.0 Q 555.1 525.0 581.2 500.0 Q 607.4 475.0 615.6 450.0 Q 623.8 425.0 650.0 400.' +
        '0 Q 676.2 375.0 684.4 350.0 Q 692.6 325.0 718.8 300.0 Q 744.9 275.0 753.1 250.0 Q 761.3 225.0 787.5 200.0 Q 813.7 175.0 821.9 150.0 Q 830.1 125.0 856.2 100.0 Q 882.4 75.0 890.6 50.' +
        '0 Q 898.8 25.0 925.0 0.0" stroke="#7765ef" fill="none" stroke-width="8" pathLength="1"/></svg></div><button id="openpack" class="packhelp">像切西瓜一样，向左或向右快速划一下（点击备用）</button></div>'), [['openpack', openPack]]);
}
function cardMarkup(n) {
    return `<img class="fullcard" src="${cardURL(n)}" alt="No.${String(n).padStart(5, '0')}">`;
}
function openPack() {
    if (mode !== 'pack' || packOpening)
        return;
    packOpening = true;
    $('packbody').classList.add('torn');
    $('openpack').disabled = true;
    let pool = Array.from({ length: 20 }, (_, i) => i + 1);
    for (let i = pool.length - 1; i > 0; i--) {
        let j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    let won = pool.slice(0, 2), token = runToken, level = selectedLevel;
    won.forEach(n => warmRewardImage(cardURL(n)));
    setTimeout(() => {
        if (token !== runToken || mode !== 'pack' || level !== selectedLevel)
            return;
        mode = 'packcards';
        skinCredits += won.length;
        progressStorage.setItem('rescueSkinCredits', String(skinCredits));
        for (let n of won)
            if (!cards.includes(n))
                cards.push(n);
        progressStorage.setItem('rescueCards', JSON.stringify(cards));
        unlocked = Math.min(24, Math.max(unlocked, selectedLevel + 1));
        progressStorage.setItem('rescueLevel', unlocked);
        panel(`<div class="shade packshade"><div class="confetti">${Array.from({ length: 45 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--r:${i * 53}deg;--d:${i % 7 * .09}s;--h:${i * 47 % 360}"></i>`).join('')}</div><div class="packcards">${won.map((n, i) => `<div class="rewardcard" role="button" tabindex="0" aria-pressed="false" aria-label="查看卡片 ${n}" style="--i:${i}">${cardMarkup(n)}</div>`).join('')}</div><div class="packactions"><button id="album">收集册 · ${cards.length}/20</button><button id="next">返回关卡</button></div></div>`, [['album', collection], ['next', levelMenu]]);
        const preview = enableRewardCardPreview();
        if (gameType() !== 1)
            setTimeout(() => {
                if (token === runToken && mode === 'packcards' && selectedLevel === level && (gameType() !== 1) && !preview.interacted)
                    levelMenu();
            }, 4500);
    }, 700);
}
const priorCollection = collection;
collection = function () {
    priorCollection();
    document.querySelectorAll('.cardgrid > div').forEach((el, i) => {
        let n = Array.from({ length: 20 }, (_, i) => i + 1)[i];
        if (cards.includes(n))
            el.innerHTML = cardMarkup(n);
    });
};
detect = function (t) {
    if (mode !== 'catch' && mode !== 'pack') {
        previousDetect(t);
        return;
    }
    resetDwell();
    if (!models.hand || video.readyState < 2 || video.currentTime === catchVideo || t - catchTick < (mode === 'catch' ? 0 : 25))
        return;
    catchVideo = video.currentTime;
    catchTick = t;
    try {
        let r = models.hand.detectForVideo(video, t), cv = $('cameraBones');
        if (cv.width !== video.videoWidth) cv.width = video.videoWidth;
        if (cv.height !== video.videoHeight) cv.height = video.videoHeight;
        let cx = cv.getContext('2d');
        cx.clearRect(0, 0, cv.width, cv.height);
        for (let p of r.landmarks) {
            cx.strokeStyle = '#a4ef9b';
            cx.lineWidth = 3;
            for (let e of handConnections) {
                cx.beginPath();
                cx.moveTo(p[e.start].x * cv.width, p[e.start].y * cv.height);
                cx.lineTo(p[e.end].x * cv.width, p[e.end].y * cv.height);
                cx.stroke();
            }
        }
        let p = r.landmarks[0];
        if (!p) {
            if (mode === 'catch' && t - level01Seen < 240) return;
            level01Target = null;
            pinchBase = null;
            fistBase = null;
            if (swipe && t - swipe.last > 220)
                swipe = null;
            return;
        }
        let q = r.worldLandmarks?.[0] || p, angles = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]].map(([a, b, c]) => fingerAngle(q[a], q[b], q[c])), dist = (a, b) => Math.hypot(q[a].x - q[b].x, q[a].y - q[b].y, q[a].z - q[b].z), palm = Math.max(.001, dist(0, 9)), x = (1 - p[9].x) * W;
        if (mode === 'catch') {
            // Shared catch controls: all six tomato collection levels.
            {
                if (paused) {
                    fistBase = null;
                    level01Target = null;
                    return;
                }
                const gap = dist(4, 8) / palm;
                const curled = angles.slice(1).filter(a => a < 150).length >= 2;
                const indexReach = dist(8, 5) / palm;
                const fist = angles.filter(a => a < 150).length >= 3 && angles[0] < 150;
                const pinch = curled && (angles[0] > 150 || indexReach > .72 || (pinchBase !== null && gap < .55));
                if (pinch && (!fist || pinchBase !== null)) {
                    fistBase = null;
                    level01Target = null;
                    pinchBase = gap;
                    const target = .55 + .90 * clamp((gap - .12) / 1.35, 0, 1);
                    potScale += (target - potScale) * .35;
                } else if (fist || (fistBase && t - level01Seen < 240 && curled)) {
                    pinchBase = null;
                    if (fist) level01Seen = t;
                    if (!fistBase) fistBase = { x, pot: catchX };
                    level01Target = clamp(fistBase.pot + (x - fistBase.x) * 3.0, 100, W - 100);
                    // Rebase at screen edges so reversing direction responds immediately.
                    if (level01Target === 100 || level01Target === W - 100) {
                        fistBase = { x, pot: level01Target };
                    }
                } else {
                    pinchBase = null;
                    if (angles.filter(a => a > 155).length >= 3 || t - level01Seen >= 240) {
                        fistBase = null;
                        level01Target = null;
                    }
                }
                return;
            }
        }
        else {
            if (packOpening)
                return;
            let sx = 1 - p[9].x, sy = p[9].y; // Fruit Ninja style: track palm, not exact finger pose.
            if (!swipe || t - swipe.last > 220) {
                swipe = { samples: [], last: t };
            }
            swipe.last = t;
            swipe.samples.push({ x: sx, y: sy, t });
            swipe.samples = swipe.samples.filter(a => t - a.t <= 450);
            for (const a of swipe.samples) {
                let dx = Math.abs(sx - a.x), dy = Math.abs(sy - a.y);
                if (dx >= .075 && dx >= dy * .8) {
                    openPack();
                    break;
                }
            }
        }
    }
    catch (e) {
        console.error(e);
    }
};
c.addEventListener('pointermove', e => {
    if (mode === 'catch' && e.buttons)
        catchX = clamp((e.clientX / innerWidth) * W, 100, W - 100);
});
c.addEventListener('wheel', e => {
    if (mode === 'catch') {
        e.preventDefault();
        potScale = clamp(potScale - e.deltaY * .001, .55, 1.45);
    }
}, { passive: false });
// Level 02 — face-controlled forest platform challenge.
for (const n of ['jump-bg', 'portal', 'branch']) {
    imgs[n] = new Image();
    imgs[n].src = `https://res.cloudinary.com/sfogid4w/image/upload/${n}.webp`;
}
let forestPlayer, forestBranches = [], forestCamera = 0, forestFace = null, forestPitch = null, forestReady = true, forestSeen = 0, forestAxis = 0, forestVideo = -1, forestTick = 0, forestRoll = 0, forestLift = 0, forestQueued = 0, forestLastJump = -Infinity;
let headCalibration = [], headNeutral = null, headUpFrames = 0;
const forestMenu = levelMenu, forestUpdate = update, forestDraw = draw, forestDetect = detect;
levelMenu = function () {
    music();
    camera();
    mode = 'levels';
    paused = false;
    resetDwell();
    showScene(4);
    panel('<div class="levelwash"></div><button class="levelback" id="back" aria-label="返回首页"><svg viewBox="0 0 48 48" width="55%" height="55%" fill="none" aria-hidden="true"><path d="M29 7 L12 24 L29 41" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg></button><div class="levelgrid">' + Array.from({ length: 24 }, (_, i) => `<button id="level${i + 1}" class="leveltile" ${i + 1 > unlocked ? 'disabled' : ''} aria-label="关卡 ${i + 1}">${String(i + 1).padStart(2, '0')}</button>`).join('') + '</div>', [['back', home]]);
    for (let n = 1; n <= 24; n++)
        $('level' + n).onclick = () => {
            if (mode !== 'levels' || n > unlocked)
                return;
            resetDwell();
            selectedLevel = n;
            [startCatch, startForest, startLevel3, startLevel4][gameType() - 1]();
        };
};
function startForest() {
    headCalibration = [];
    headNeutral = null;
    headUpFrames = 0;
    mode = 'forest';
    paused = false;
    clear();
    remaining = 60 - tier() * 2;
    lives = 3;
    forestCamera = 0;
    forestFace = null;
    forestPitch = null;
    forestReady = true;
    forestAxis = 0;
    forestSeen = 0;
    forestVideo = -1;
    forestTick = 0;
    forestRoll = 0;
    forestLift = 0;
    forestQueued = 0;
    forestLastJump = -Infinity;
    forestBranches = [{ x: 470, y: 660, w: 205 }, { x: 650, y: 570, w: 205 }, { x: 490, y: 480, w: 155 }, { x: 370, y: 395, w: 155 }, { x: 650, y: 310, w: 205 }, { x: 470, y: 220, w: 155 }, { x: 340, y: 140, w: 155 }, { x: 630, y: 75, w: 205 }, { x: 760, y: -15, w: 155 }, { x: 610, y: -105, w: 200 }, { x: 470, y: -195, w: 155 }, { x: 370, y: -285, w: 200 }];
    if (tier()) {
        for (let q of forestBranches)
            q.w *= 1 - .045 * tier();
        for (let i = 0; i < tier() * 2; i++) {
            let q = forestBranches.at(-1);
            forestBranches.push({ x: i % 2 ? 370 : 530, y: q.y - 90, w: 200 * (1 - .045 * tier()) });
        }
    }
    forestPlayer = { x: 470, y: 624, vy: 0, ground: true, index: 0 };
    $('hint').textContent = '抬头跳跃 · 左右移动头部控制方向';
    $('pause').textContent = 'Ⅱ';
    camera();
}
function forestJump() {
    if (mode === 'forest' && !paused && forestPlayer.ground) {
        forestPlayer.ground = false;
        forestPlayer.vy = -535;
        tone(76);
    }
}
window.addEventListener('keydown', e => {
    if (mode === 'forest' && e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        forestJump();
    }
});
function forestFail(msg) {
    mode = 'forestfail';
    panel(`<div class="shade"><div class="dialog center">${msg}<button id="retry">重新挑战</button><button id="back">返回关卡</button></div></div>`, [['retry', startForest], ['back', levelMenu]]);
}
update = function (dt) {
    if (mode !== 'forest') {
        forestUpdate(dt);
        return;
    }
    if (paused)
        return;
    if (headNeutral)
        remaining = Math.max(0, remaining - dt);
    if (!remaining) {
        forestFail('时间到啦！');
        return;
    }
    let p = forestPlayer, axis = keys.ArrowLeft ? -1 : keys.ArrowRight ? 1 : performance.now() - forestSeen < 250 ? forestAxis : 0;
    p.x = clamp(p.x + axis * 490 * dt, 32, W - 32);
    if (p.ground && Math.abs(p.x - forestBranches[p.index].x) > forestBranches[p.index].w / 2 + 15)
        p.ground = false;
    if (!p.ground) {
        let old = p.y;
        p.vy += 1000 * dt;
        p.y += p.vy * dt;
        if (p.vy > 0) {
            for (let i = forestBranches.length - 1; i >= 0; i--) {
                let q = forestBranches[i];
                if (old + 36 <= q.y && p.y + 36 >= q.y && Math.abs(p.x - q.x) < q.w / 2 + 12) {
                    p.y = q.y - 36;
                    p.vy = 0;
                    p.ground = true;
                    p.index = i;
                    tone(67, .12);
                    break;
                }
            }
        }
    }
    const targetCamera = p.y - 350;
    forestCamera += (targetCamera - forestCamera) * Math.min(1, dt * 12);
    let end = forestBranches.at(-1);
    if (p.ground && p.index === forestBranches.length - 1 && Math.abs(p.x - end.x) < 65) {
        showPack();
        return;
    }
    if (p.y > forestBranches[0].y + 230) {
        lives--;
        tone(43);
        if (!lives) {
            forestFail('生命用完啦！');
            return;
        }
        let q = forestBranches[p.index];
        p.x = q.x;
        p.y = q.y - 36;
        p.vy = 0;
        p.ground = true;
        forestCamera = p.y - 350;
    }
};
detect = function (t) {
    if (mode !== 'forest' || paused) {
        forestDetect(t);
        return;
    }
    resetDwell();
    if (!models.pose || video.readyState < 2 || video.currentTime === forestVideo || t - forestTick < 16)
        return;
    forestVideo = video.currentTime;
    forestTick = t;
    try {
        const r = models.pose.detectForVideo(video, t), p = r.faceLandmarks[0], m = r.facialTransformationMatrixes?.[0]?.data;
        if (!p || !m || m.length !== 16) {
            forestAxis = 0;
            forestQueued = 0;
            headUpFrames = 0;
            return;
        }
        forestSeen = t;
        // MediaPipe column-major rigid transform: positive pitch raises the nose.
        const pitch = Math.atan2(m[6], m[10]) * 180 / Math.PI;
        const yaw = Math.atan2(-m[2], Math.hypot(m[0], m[1])) * 180 / Math.PI;
        const x = (p[33].x + p[263].x) / 2;
        const width = Math.max(.05, Math.hypot(p[33].x - p[263].x, p[33].y - p[263].y));
        if (!headNeutral) {
            forestAxis = 0;
            headCalibration.push({ pitch, yaw, x, width });
            $('tracking').textContent = '请正视电脑，正在校准头部';
            if (headCalibration.length >= 24) {
                const median = k => headCalibration.map(v => v[k]).sort((a, b) => a - b)[12];
                headNeutral = { pitch: median('pitch'), yaw: median('yaw'), x: median('x'), width: median('width') };
            }
            return;
        }
        const lift = pitch - headNeutral.pitch;
        const turn = yaw - headNeutral.yaw;
        const shift = (headNeutral.x - x) / headNeutral.width;
        const move = Math.abs(shift) > .13 ? Math.sign(shift) * Math.min(1, (Math.abs(shift) - .13) * 3) : 0;
        const rotate = Math.abs(turn) > 9 ? Math.sign(turn) * Math.min(1, (Math.abs(turn) - 9) / 12 + .25) : 0;
        forestAxis = Math.abs(move) >= Math.abs(rotate) ? move : rotate;
        if (lift > 8)
            headUpFrames++;
        else
            headUpFrames = 0;
        if (lift < 3) {
            forestReady = true;
            forestQueued = 0;
        }
        if (headUpFrames >= 2 && forestReady) {
            forestReady = false;
            if (forestPlayer.ground) {
                forestJump();
                forestLastJump = t;
            }
        }
        $('tracking').textContent = 'MediaPipe · ' + (lift > 8 ? '抬头' : forestAxis < 0 ? '向左' : forestAxis > 0 ? '向右' : '正视');
        const cv = $('cameraBones');
        cv.width = video.videoWidth;
        cv.height = video.videoHeight;
        const cx = cv.getContext('2d');
        cx.fillStyle = '#b9ef9b';
        for (const a of p)
            cx.fillRect(a.x * cv.width, a.y * cv.height, 2, 2);
    }
    catch (e) {
        forestAxis = 0;
        headUpFrames = 0;
        console.error(e);
    }
};
function drawForest() {
    g.clearRect(0, 0, W, H);
    image('jump-bg', 0, 0, W, H);
    for (let q of forestBranches) {
        let y = q.y - forestCamera;
        image('branch', q.x - q.w / 2, y - q.w * .17, q.w, q.w * .281);
    }
    let q = forestBranches.at(-1);
    image('portal', q.x - 68, q.y - forestCamera - 195, 136, 195);
    let p = forestPlayer;
    tomato(p.x, p.y - forestCamera, 36);
    g.save();
    g.shadowColor = '#53604455';
    g.shadowBlur = 5;
    g.shadowOffsetY = 4;
    rect(1050, 28, 125, 86, '#ffffed', 26);
    g.restore();
    g.fillStyle = '#405c43';
    g.textAlign = 'left';
    g.font = '16px "Oleo Script Swash Caps", Georgia';
    g.fillText('time', 1065, 51);
    g.textAlign = 'center';
    g.font = '48px "Oleo Script Swash Caps", Georgia';
    g.fillText(Math.ceil(remaining), 1112, 96);
    for (let i = 0; i < 3; i++)
        text('♥', 1067 + i * 43, 151, 36, i < lives ? '#405c43' : '#b7b9a8');
    if (paused && mode === 'forest')
        text('PAUSED', 600, 360, 56, '#405c43');
}
draw = function () {
    if (forestPlayer && (mode === 'forest' || mode === 'forestfail' || (gameType() === 2 && ['pack', 'packcards'].includes(mode)))) {
        drawForest();
        return;
    }
    forestDraw();
};
// Level 03: independent kitchen sorting challenge.
function startLevel3() {
    startFood('sort');
    lastGame = 'sort';
    potX = 820;
    potDir = -1;
    potY = 485;
    camera();
}
const level3Award = award, level3Draw = draw, level3Fail = fail;
award = function (ok, bomb = false, points = 100) {
    if (gameType() !== 3 || mode !== 'sort') {
        level3Award(ok, bomb, points);
        return;
    }
    if (ok) {
        score += points;
        if (points === 150)
            spoiled++;
        tone(84);
    }
    else {
        lives--;
        tone(43);
    }
    if (lives <= 0) {
        fail();
        return;
    }
    if (score >= sortGoal())
        showPack();
};
fail = function () {
    if (gameType() !== 3 || mode !== 'sort') {
        level3Fail();
        return;
    }
    mode = 'sortfail';
    panel('<div class="shade"><div class="dialog center">再试一次吧！<button id="retry">重新挑战</button><button id="back">返回关卡</button></div></div>', [['retry', startLevel3], ['back', levelMenu]]);
};
draw = function () {
    if (gameType() !== 3 || !['sort', 'sortfail', 'pack', 'packcards'].includes(mode)) {
        level3Draw();
        return;
    }
    g.clearRect(0, 0, W, H);
    image('bg', 0, 0, W, H);
    image('soup', potX - 340, potY, 680, 280);
    for (const f of food)
        drawSortFood(f);
    hudBox('spoiled', spoiled, 15, 16);
    hudBox('time', Math.ceil(remaining), 140, 16);
    hudBox('score', score.toLocaleString(), 1010, 16, 170);
    text('♥'.repeat(lives), 1100, 130, 28, '#405c43');
    $('hud').textContent = '';
    if (paused && mode === 'sort')
        text('PAUSED', 600, 360, 56, '#405c43');
};
// Level 04 — food checking, independent from the other three levels.
let checkFood = null, checkCount = 0, checkWrong = 0, checkVideo = -1, checkTick = 0, checkPose = '', checkSince = 0, checkArmed = true, checkFeedback = '', checkFlash = 0;
function nextCheck() {
    let options = fresh.filter(n => n !== checkFood?.img);
    checkFood = { img: options[Math.floor(Math.random() * options.length)], bad: Math.random() < .5 };
}
function startLevel4() {
    mode = 'checking';
    paused = false;
    clear();
    resetDwell();
    remaining = 30 - tier();
    checkCount = 0;
    checkWrong = 0;
    checkPose = '';
    checkArmed = true;
    checkFlash = 0;
    checkVideo = -1;
    nextCheck();
    $('hint').textContent = '';
    camera();
}
function answerCheck(isFresh) {
    if (mode !== 'checking' || paused || checkFlash > 0)
        return;
    let ok = isFresh !== checkFood.bad;
    if (ok) {
        checkCount++;
        tone(84);
    }
    else {
        checkWrong++;
        tone(43);
    }
    checkFeedback = ok ? 'Correct!' : 'Try again';
    checkFlash = .35 - .025 * tier();
    if (checkCount >= checkGoal()) {
        showPack();
    }
}
const checkUpdate = update, checkDraw = draw, checkDetect = detect;
update = function (dt) {
    if (mode !== 'checking') {
        checkUpdate(dt);
        return;
    }
    if (paused)
        return;
    remaining = Math.max(0, remaining - dt);
    if (!remaining) {
        mode = 'checkfail';
        panel('<div class="shade"><div class="dialog center">时间到啦！<button id="retry">重新挑战</button><button id="back">返回关卡</button></div></div>', [['retry', startLevel4], ['back', levelMenu]]);
        return;
    }
    if (checkFlash > 0) {
        checkFlash -= dt;
        if (checkFlash <= 0)
            nextCheck();
    }
};
detect = function (t) {
    if (mode !== 'checking' || paused) {
        checkDetect(t);
        return;
    }
    resetDwell();
    if (!models.hand || video.readyState < 2 || video.currentTime === checkVideo || t - checkTick < 25)
        return;
    checkVideo = video.currentTime;
    checkTick = t;
    try {
        let r = models.hand.detectForVideo(video, t);
        let pose = '';
        for (let i = 0; i < r.landmarks.length; i++) {
            let q = r.worldLandmarks?.[i] || r.landmarks[i];
            let a = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]].map(([x, y, z]) => fingerAngle(q[x], q[y], q[z]));
            if (a.every(v => v > 145)) {
                pose = 'bad';
                break;
            }
            if (a[0] > 145 && a[1] > 145 && a[2] < 140 && a[3] < 140) {
                pose = 'fresh';
                break;
            }
        }
        if (pose !== checkPose) {
            checkPose = pose;
            checkSince = t;
            checkArmed = true;
        }
        if (pose && checkArmed && t - checkSince >= 110 && checkFlash <= 0) {
            checkArmed = false;
            answerCheck(pose === 'fresh');
        }
    }
    catch (e) {
        console.error(e);
    }
};
function checkLabel(x, y, emoji, label, sub) {
    rect(x - 112, y - 75, 224, 150, '#ffffed', 25);
    text(emoji, x, y - 8, 48, '#405c43');
    text(label, x, y + 28, 24, '#405c43');
    text(sub, x, y + 53, 16, '#405c43');
}
draw = function () {
    if (gameType() !== 4 || !['checking', 'checkfail', 'pack', 'packcards'].includes(mode)) {
        checkDraw();
        return;
    }
    g.clearRect(0, 0, W, H);
    image('camp', 0, 0, W, H);
    g.save();
    g.shadowColor = '#405c4344';
    g.shadowBlur = 5;
    g.shadowOffsetY = 4;
    rect(436, 125, 328, 470, '#ffffed', 26);
    g.restore();
    g.fillStyle = '#405c43';
    g.textAlign = 'left';
    g.font = '22px "Oleo Script Swash Caps", Georgia';
    g.fillText('Food checking', 460, 168);
    if (checkFood) {
        let a = imgs[checkFood.img], ratio = a?.naturalWidth / a?.naturalHeight || 1, w = Math.min(252, 260 * ratio), h = w / ratio;
        g.save();
        if (checkFood.bad)
            g.filter = 'brightness(.67) saturate(.48)';
        image(checkFood.img, 600 - w / 2, 380 - h / 2, w, h);
        g.restore();
    }
    checkLabel(235, 360, '✌', '新鲜 · Fresh', '比耶');
    checkLabel(965, 360, '✋', '变质 · Spoiled', '张开手掌');
    hudBox('spoiled', checkWrong, 24, 24, 100);
    hudBox('time', Math.ceil(remaining), 982, 24, 108);
    text(checkCount + '/' + checkGoal(), 600, 555, 28, '#405c43');
    if (checkFlash > 0)
        text(checkFeedback, 600, 205, 23, '#405c43');
    $('hud').textContent = '';
};
window.addEventListener('keydown', e => {
    if (mode === 'checking' && !e.repeat) {
        if (e.key.toLowerCase() === 'v')
            answerCheck(true);
        if (e.key.toLowerCase() === 'b')
            answerCheck(false);
    }
});
c.addEventListener('click', e => {
    if (mode !== 'checking')
        return;
    let r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H;
    if (y > 285 && y < 435) {
        if (x > 123 && x < 347)
            answerCheck(true);
        if (x > 853 && x < 1077)
            answerCheck(false);
    }
});
function gameType() {
    return (selectedLevel - 1) % 4 + 1;
}
function tier() {
    return Math.floor((selectedLevel - 1) / 4);
}
function catchGoal() {
    return 10 + 2 * tier();
}
function sortGoal() {
    return 1500 + 300 * tier();
}
function checkGoal() {
    return 10 + tier();
}
// Fresh run and independent game controls.
let runToken = 0;
function chooseRun() {
    resetDwell();
    paused = false;
    mode = 'home';
    panel('<div class="shade"><div class="dialog center runChoice"><h2>RESCUE TOMATO</h2><p>选择游戏方式</p><button id="continueRun">继续游戏</button><button id="restartRun">重新开始</button><button id="cancelRun">返回首页</button></div></div>', [['continueRun', () => {
                resetDwell();
                levelMenu();
            }], ['restartRun', startNewRun], ['cancelRun', home]]);
}
function startNewRun() {
    runToken++;
    cards = [];
    outfits = [skinNames[0]];
    wear = skinNames[0];
    skinCredits = 0;
    unlocked = 1;
    selectedLevel = 1;
    score = 0;
    lives = 3;
    remaining = 0;
    caught = 0;
    spoiled = 0;
    checkCount = 0;
    checkWrong = 0;
    food = [];
    held = null;
    spawn = 0;
    clock = 0;
    paused = false;
    transition = null;
    keys = {};
    sortTracks.clear();
    sortVisualTracks.clear();
    packOpening = false;
    swipe = null;
    resetDwell();
    progressStorage.setItem('rescueCards', '[]');
    progressStorage.setItem('rescueOutfits', JSON.stringify(outfits));
    progressStorage.setItem('rescueWear', wear);
    progressStorage.setItem('rescueSkinCredits', '0');
    progressStorage.setItem('rescueLevel', '1');
    levelMenu();
}
const goHome = home;
home = function () {
    runToken++;
    paused = false;
    transition = null;
    packOpening = false;
    swipe = null;
    keys = {};
    resetDwell();
    $('hint').textContent = '';
    goHome();
};
const controls = document.createElement('div');
controls.id = 'gameControls';
const pauseButton = $('floatingPause');
controls.append(pauseButton);
const homeButton = document.createElement('button');
homeButton.id = 'gameHome';
homeButton.setAttribute('aria-label', '返回首页');
homeButton.title = '返回首页';
homeButton.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10 12 3 21 10 M5 9v12h5v-7h4v7h5V9"/></svg>';
homeButton.onclick = () => home();
controls.append(homeButton);
$('stage').append(controls);
const activeModes = ['catch', 'forest', 'sort', 'checking', 'jump', 'quick'];
(function controlsLoop() {
    let active = activeModes.includes(mode);
    controls.hidden = !(active || ['pack', 'packcards'].includes(mode));
    pauseButton.style.display = active ? 'grid' : 'none';
    pauseButton.textContent = paused ? '▶' : 'Ⅱ';
    pauseButton.setAttribute('aria-label', paused ? '继续游戏' : '暂停游戏');
    requestAnimationFrame(controlsLoop);
})();
const detectWithPause = detect;
detect = function (t) {
    if (paused && activeModes.includes(mode))
        return;
    detectWithPause(t);
};
const drawWithPause = draw;
draw = function () {
    drawWithPause();
    if (paused && activeModes.includes(mode)) {
        rect(0, 0, W, H, '#0005');
        text('PAUSED', 600, 360, 56, '#ffffed');
    }
};
home();
// Reward cards: click to bring forward, click again to return.
function enableRewardCardPreview() {
    const rewardCards = [...document.querySelectorAll('.packcards .rewardcard')];
    const state = { interacted: false };
    function toggleCard(card) {
        state.interacted = true;
        const shouldExpand = !card.classList.contains('is-forward');
        rewardCards.forEach((item) => {
            const expanded = item === card && shouldExpand;
            item.classList.toggle('is-forward', expanded);
            item.setAttribute('aria-pressed', String(expanded));
        });
    }
    rewardCards.forEach((card) => {
        card.addEventListener('click', () => toggleCard(card));
        card.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.stopPropagation();
                toggleCard(card);
            }
        });
    });
    return state;
}
