const assets = new URL('./assets/', document.baseURI);
const $ = (selector) => document.querySelector(selector);
const stage = $('#stage');
const film = $('#stage-video');
const slider = $('#angle');
const angleValue = $('#angle-value');
const status = $('#stage-state');
const stageBottom = $('#stage-bottom');
const scrubber = $('#scrubber');
const poster = $('#stage-poster');
const playControl = $('#play-control');
const heroPlay = $('#hero-play');
const inkToggle = $('#ink-toggle');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const cases = {
  hall: { name: '祈年殿', poster: 'hall-poster.webp' },
  gate: { name: '故宫午门', poster: 'gate-poster.webp' },
};

const downloads = new Map();
let key = 'hall';
let mode = '3d';
let viewer;
let viewerLib;
let pending = 0;
let angle = 180;
let animation = 0;
let white = false;
let ready = false;
let interaction = false;
let failed = false;

function asset(file) {
  return new URL(file, assets).href;
}

function updateAngle(value) {
  angle = value;
  const display = Math.round(value);
  slider.value = display;
  slider.style.setProperty('--progress', (value / 180 * 100) + '%');
  slider.setAttribute('aria-valuetext', display + ' 度');
  angleValue.value = display + '°';
  if (ready) viewer.setAngle(value);
}

function updatePlayer(playing) {
  const label = playing ? '暂停书页开合' : '播放书页开合';
  playControl.innerHTML = playing ? '<span aria-hidden="true">Ⅱ</span>' : '<span aria-hidden="true">▶</span>';
  playControl.setAttribute('aria-label', label);
  heroPlay.innerHTML = playing ? '<span aria-hidden="true">Ⅱ</span> ' + label : '<span aria-hidden="true">▶</span> ' + label;
}

function stopMotion() {
  cancelAnimationFrame(animation);
  animation = 0;
  updatePlayer(false);
}

function smooth(t) {
  const p = Math.min(1, Math.max(0, t));
  return p * p * (3 - 2 * p);
}

function cycle(teaser = false) {
  if (mode !== '3d' || !ready) return;
  stopMotion();
  updatePlayer(true);
  const start = performance.now();
  const duration = teaser ? 2100 : 7000;
  const frame = (now) => {
    const t = (now - start) / duration;
    const fraction = teaser
      ? .43 + .57 * smooth(t)
      : smooth((t - .055) / .35) - smooth((t - .56) / .365);
    updateAngle(180 * fraction);
    if (t < 1) animation = requestAnimationFrame(frame);
    else stopMotion();
  };
  animation = requestAnimationFrame(frame);
}

async function showModel() {
  if (failed) return;
  const turn = ++pending;
  const selected = key;
  ready = false;
  stage.classList.remove('is-live');
  status.textContent = '加载互动模型';
  stageBottom.hidden = true;
  scrubber.hidden = true;
  try {
    viewerLib ??= import('./viewer.js');
    const { Viewer, readFold } = await viewerLib;
    if (turn !== pending || mode !== '3d') return;
    viewer ??= new Viewer($('#canvas-host'));
    if (!downloads.has(selected)) {
      const load = readFold(asset(selected + '.fold')).catch((err) => {
        downloads.delete(selected);
        throw err;
      });
      downloads.set(selected, load);
    }
    const data = await downloads.get(selected);
    if (turn !== pending || mode !== '3d') return;
    viewer.setModel(data, selected);
    ready = true;
    updateAngle(180);
    status.textContent = '实时 3D';
    stage.classList.add('is-live');
    stageBottom.hidden = false;
    scrubber.hidden = false;
    if (!interaction && !reducedMotion.matches) cycle(true);
  } catch {
    if (turn !== pending) return;
    failed = true;
    $('[data-mode="3d"]').disabled = true;
    setMode('film');
  }
}

function setMode(next) {
  stopMotion();
  pending += 1;
  mode = next;
  document.querySelectorAll('[data-mode]').forEach((button) => {
    button.setAttribute('aria-pressed', button.dataset.mode === mode);
  });
  film.hidden = next !== 'film';
  stage.classList.toggle('is-film', next === 'film');
  if (next === 'film') {
    stage.classList.remove('is-live');
    status.textContent = failed ? '实录 · 3D 暂不可用' : '开合实录';
    stageBottom.hidden = true;
    scrubber.hidden = true;
  } else {
    film.pause();
    showModel();
  }
}

function selectCase(next, scroll) {
  interaction = true;
  stopMotion();
  key = next;
  const item = cases[key];
  document.querySelectorAll('[data-case]').forEach((button) => {
    button.setAttribute('aria-pressed', button.dataset.case === key);
  });
  poster.src = asset(item.poster);
  poster.alt = item.name + '立体书展开状态';
  film.src = asset(key + '.mp4');
  film.poster = asset(item.poster);
  film.setAttribute('aria-label', item.name + '书页开合视频');
  if (mode === '3d') showModel();
  if (scroll) stage.scrollIntoView({ block: 'center', behavior: reducedMotion.matches ? 'instant' : 'smooth' });
}

function togglePlayback() {
  interaction = true;
  if (mode === 'film') {
    if (film.paused) film.play().catch(() => {});
    else film.pause();
    return;
  }
  if (animation) stopMotion();
  else if (ready) cycle();
  else {
    setMode('film');
    film.play().catch(() => {});
  }
}

heroPlay.addEventListener('click', togglePlayback);
playControl.addEventListener('click', togglePlayback);
film.addEventListener('play', () => updatePlayer(true));
film.addEventListener('pause', () => updatePlayer(false));
slider.addEventListener('input', () => {
  interaction = true;
  stopMotion();
  updateAngle(Number(slider.value));
});
$('#canvas-host').addEventListener('pointerdown', () => { interaction = true; });
inkToggle.addEventListener('click', () => {
  white = !white;
  inkToggle.setAttribute('aria-pressed', white);
  $('#ink-text').textContent = white ? '白模' : '印刷版';
  inkToggle.title = white ? '切换印刷版' : '切换白模';
  viewer?.setWhite(white);
});
document.querySelectorAll('[data-case], [data-open-case]').forEach((button) => {
  button.addEventListener('click', () => selectCase(button.dataset.case || button.dataset.openCase, Boolean(button.dataset.openCase)));
});
document.querySelectorAll('[data-mode]').forEach((button) => button.addEventListener('click', () => {
  interaction = true;
  if (button.dataset.mode !== mode) setMode(button.dataset.mode);
}));

const compare = $('#compare');
compare.addEventListener('input', () => {
  $('#compare-view').style.setProperty('--split', compare.value + '%');
  compare.setAttribute('aria-valuetext', '原稿 ' + compare.value + '%，修订稿 ' + (100 - compare.value) + '%');
});
const comparisons = {
  gate: ['早期午门模型把透视差异做进了实体。拖动分割线，对比 Agent 修订前后的正视图，观察中央轴线、两侧楼亭和屋檐轮廓。', '原午门纸模的两侧楼亭宽高不一致', '新版午门的双楼亭沿正中主轴镜像对称'],
  hall: ['早期三层台基等宽，正面像宽平的阶台。修订后，每层直径逐级缩小，两侧栏板沿圆形台基连续转弯。', '原祈年殿纸模的三层台基等宽', '新版祈年殿的三层圆形台基从下到上逐级收拢'],
};
const compareTabs = [...document.querySelectorAll('[data-compare-case]')];
compareTabs.forEach((button) => button.addEventListener('click', () => {
  const selected = button.dataset.compareCase;
  compareTabs.forEach((item) => item.setAttribute('aria-pressed', item === button));
  const [description, beforeAlt, afterAlt] = comparisons[selected];
  $('#compare-description').textContent = description;
  $('#compare-before').src = asset(selected + '-previous.webp');
  $('#compare-before').alt = beforeAlt;
  $('#compare-after').src = asset(selected + '-front.webp');
  $('#compare-after').alt = afterAlt;
}));
const steps = {
  read: ['INPUT / PART INVENTORY', '找出决定辨识度的部件', '从图像提取轮廓、部件数、主轴以及遮挡关系。祈年殿的三重屋檐、圆台基与双跑楼梯进入同一份建模清单。', 'hall-front.webp', '祈年殿 · 白模正视'],
  build: ['COMPILE / PAPER GEOMETRY', '把形状落到纸片与连接', 'Agent 用 SDK 写出裁切轮廓、坡面、折线和胶位。祈年殿的圆台基、栏板和直梯都由真实的纸面构成。', 'hall-plan.webp', '祈年殿 · 俯视与剖视'],
  check: ['TEST / OPENING CYCLE', '沿开合轨迹查穿插与松动', '编译后检查开合角度、纸面穿插、关节约束、纸样边界与支承。对通过初筛的候选做 38 个角度的加密采样。', 'gate-oblique.webp', '故宫午门 · 斜视白模'],
  revise: ['REVIEW / REPAIR', '把失败证据交回下一轮', '观察者独立评审白模、印刷版与场景。午门的轴线偏差和屋檐轮廓成为局部修订目标，修完再跑同一组验收。', 'gate-front.webp', '故宫午门 · 对称修订稿正视'],
};
const tabs = [...document.querySelectorAll('[data-step]')];
function activateTab(tab) {
  tabs.forEach((item) => {
    item.setAttribute('aria-selected', item === tab);
    item.tabIndex = item === tab ? 0 : -1;
  });
  const [meta, title, description, image, caption] = steps[tab.dataset.step];
  $('#flow-panel').setAttribute('aria-labelledby', tab.id);
  $('#flow-meta').textContent = meta;
  $('#flow-title').textContent = title;
  $('#flow-description').textContent = description;
  $('#flow-image').src = asset(image);
  $('#flow-image').alt = caption;
  $('#flow-caption').textContent = caption;
}
tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => activateTab(tab));
  tab.addEventListener('keydown', (event) => {
    const offsets = { ArrowLeft: -1, ArrowRight: 1 };
    let next;
    if (event.key in offsets) next = tabs[(index + offsets[event.key] + tabs.length) % tabs.length];
    else if (event.key === 'Home') next = tabs[0];
    else if (event.key === 'End') next = tabs.at(-1);
    else return;
    event.preventDefault();
    activateTab(next);
    next.focus();
  });
});

$('#copy-code').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  try {
    await navigator.clipboard.writeText($('#sdk-example').innerText);
    button.textContent = '已复制';
  } catch {
    const selection = getSelection();
    const range = document.createRange();
    range.selectNodeContents($('#sdk-example'));
    selection.removeAllRanges();
    selection.addRange(range);
    button.textContent = '代码已选中';
  }
  setTimeout(() => { button.textContent = '复制代码'; }, 2200);
});

showModel();
