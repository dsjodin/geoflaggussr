import { feature } from 'topojson-client';
import { api } from './api.js';
import { createGlobe } from './globe.js';

const COLORS = {
  correctFill: 'rgba(47, 191, 113, 0.45)',
  correctStroke: '#5df59f',
  wrongFill: 'rgba(229, 72, 77, 0.45)',
  wrongStroke: '#ff8a8d',
  correct: '#2fbf71',
  wrong: '#e5484d',
};
const OVERVIEW_ALT = 2.4;
const REVEAL_MS = 3000;
const NAME_KEY = 'geoflaggussr:name';

const $ = (id) => document.getElementById(id);
const el = {
  globe: $('globe'),
  stats: $('stats'),
  statIndex: $('stat-index'),
  statTotal: $('stat-total'),
  statScore: $('stat-score'),
  question: $('question'),
  flag: $('flag'),
  timerFill: $('timer-fill'),
  feedback: $('feedback'),
  feedbackTitle: $('feedback-title'),
  feedbackText: $('feedback-text'),
  nextBtn: $('next-btn'),
  start: $('start'),
  startBtn: $('start-btn'),
  startBoard: $('start-board'),
  result: $('result'),
  resultTitle: $('result-title'),
  resultSummary: $('result-summary'),
  answers: $('answers'),
  nameForm: $('name-form'),
  nameInput: $('name-input'),
  formMsg: $('form-msg'),
  resultBoard: $('result-board'),
  againBtn: $('again-btn'),
  toast: $('toast'),
};

const state = {
  phase: 'menu', // menu | loading | question | reveal | result
  game: null,
  index: 0,
  score: 0,
  results: [],
  timerStart: 0,
  timerRaf: 0,
  revealTimer: 0,
};

let features = [];

// --- Globen -----------------------------------------------------------------

const world = createGlobe(el.globe, { onClick: (coords) => submitClick(coords) });
const { controls } = world;
controls.autoRotate = true;
world.jumpTo({ lat: 25, lng: 15, altitude: OVERVIEW_ALT });

function featuresOf(iso) {
  return features.filter((f) => f.properties.iso === iso);
}

function altitudeFor(area) {
  if (area > 3_000_000) return 1.9;
  if (area > 500_000) return 1.35;
  if (area > 50_000) return 0.9;
  return 0.6;
}

// --- Spelflöde --------------------------------------------------------------

async function startGame() {
  clearTimeout(state.revealTimer);
  el.startBtn.disabled = true;
  el.againBtn.disabled = true;
  try {
    const game = await api.newGame();
    Object.assign(state, { game, index: 0, score: 0, results: [], phase: 'loading' });
    el.statTotal.textContent = game.questions;
    el.start.classList.add('hidden');
    el.result.classList.add('hidden');
    el.stats.classList.remove('hidden');
    controls.autoRotate = false;
    world.flyTo({ altitude: OVERVIEW_ALT });
    showQuestion();
  } catch (err) {
    toast(err.message);
  } finally {
    el.startBtn.disabled = false;
    el.againBtn.disabled = false;
  }
}

function showQuestion() {
  clearReveal();
  state.phase = 'loading';
  el.feedback.classList.add('hidden');
  el.statIndex.textContent = state.index + 1;
  el.statScore.textContent = state.score;
  el.timerFill.style.transform = 'scaleX(1)';
  el.timerFill.classList.remove('low');
  el.question.classList.remove('hidden', 'revealing');
  el.flag.classList.remove('loaded');

  el.flag.onload = () => {
    el.flag.classList.add('loaded');
    state.phase = 'question';
    world.setHoverEnabled(true);
    startTimer();
  };
  el.flag.onerror = () => toast('Kunde inte ladda flaggan.');
  el.flag.src = api.flagUrl(state.game.id, state.index);
}

function startTimer() {
  state.timerStart = performance.now();
  const limit = state.game.timeLimitMs;
  const tick = (now) => {
    if (state.phase !== 'question') return;
    const left = Math.max(0, 1 - (now - state.timerStart) / limit);
    el.timerFill.style.transform = `scaleX(${left})`;
    el.timerFill.classList.toggle('low', left < 0.25);
    if (left <= 0) submitAnswer(null);
    else state.timerRaf = requestAnimationFrame(tick);
  };
  state.timerRaf = requestAnimationFrame(tick);
}

function submitClick(coords) {
  if (state.phase !== 'question' || !coords) return;
  submitAnswer({ lat: coords.lat, lng: coords.lng });
}

async function submitAnswer(click) {
  if (state.phase !== 'question') return;
  state.phase = 'reveal';
  cancelAnimationFrame(state.timerRaf);
  world.setHoverEnabled(false);

  let result;
  try {
    result = await api.answer(state.game.id, click);
  } catch (err) {
    toast(err.message);
    state.phase = 'question';
    world.setHoverEnabled(true);
    startTimer();
    return;
  }
  state.results.push(result);
  state.score = result.totalScore;
  state.index += 1;
  el.statScore.textContent = state.score;
  reveal(result, click);
}

function reveal(result, click) {
  el.question.classList.add('revealing');
  const marks = [];
  if (result.clicked && !result.correct) {
    const clicked = result.clicked.iso
      ? featuresOf(result.clicked.iso)
      : features.filter((f) => f.properties.name === result.clicked.name);
    for (const f of clicked) marks.push({ feature: f, fill: COLORS.wrongFill, stroke: COLORS.wrongStroke });
  }
  for (const f of featuresOf(result.iso)) marks.push({ feature: f, fill: COLORS.correctFill, stroke: COLORS.correctStroke });
  world.highlight(marks);

  const { lat, lng, area } = result.target;
  world.setMarkers({
    label: { lat, lng, text: result.name },
    click: click ? { ...click, color: result.correct ? COLORS.correct : COLORS.wrong } : null,
  });
  world.flyTo({ lat, lng, altitude: altitudeFor(area) });

  el.feedback.classList.remove('hidden', 'is-correct', 'is-wrong');
  el.feedback.classList.add(result.correct ? 'is-correct' : 'is-wrong');
  if (result.correct) {
    el.feedbackTitle.textContent = `Rätt! +${result.points} p`;
    el.feedbackText.textContent = `${result.name}, på ${(result.elapsedMs / 1000).toFixed(1)} s`;
  } else if (result.timedOut) {
    el.feedbackTitle.textContent = 'Tiden tog slut';
    el.feedbackText.textContent = `Rätt svar: ${result.name}`;
  } else {
    el.feedbackTitle.textContent = 'Fel';
    const where = result.clicked ? `Du klickade på ${result.clicked.name}.` : `Du klickade ${result.distanceKm} km bort.`;
    el.feedbackText.textContent = `${where} Rätt svar: ${result.name}`;
  }

  const last = result.finished;
  el.nextBtn.textContent = last ? 'Se resultat' : 'Nästa';
  el.nextBtn.onclick = () => (last ? showResult() : nextQuestion());
  state.revealTimer = setTimeout(el.nextBtn.onclick, REVEAL_MS);
}

function clearReveal() {
  clearTimeout(state.revealTimer);
  world.highlight([]);
  world.setMarkers();
}

function nextQuestion() {
  clearTimeout(state.revealTimer);
  world.flyTo({ altitude: OVERVIEW_ALT });
  showQuestion();
}

// --- Resultat och topplista -------------------------------------------------

async function showResult() {
  clearReveal();
  state.phase = 'result';
  el.question.classList.add('hidden');
  el.feedback.classList.add('hidden');
  el.stats.classList.add('hidden');
  controls.autoRotate = true;
  world.flyTo({ altitude: OVERVIEW_ALT });

  const correct = state.results.filter((r) => r.correct).length;
  el.resultTitle.textContent = `${state.score} poäng`;
  el.resultSummary.textContent = `${correct} av ${state.results.length} rätt.`;

  el.answers.replaceChildren(
    ...state.results.map((r, i) => {
      const li = document.createElement('li');
      li.className = r.correct ? 'ok' : 'miss';
      const img = document.createElement('img');
      img.src = api.flagUrl(state.game.id, i);
      img.alt = '';
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = r.name;
      const detail = document.createElement('span');
      detail.className = 'detail';
      detail.textContent = r.correct ? `${(r.elapsedMs / 1000).toFixed(1)} s` : r.timedOut ? 'tiden slut' : 'fel';
      const pts = document.createElement('span');
      pts.className = 'pts';
      pts.textContent = `${r.points} p`;
      li.append(img, name, detail, pts);
      return li;
    })
  );

  el.nameForm.classList.remove('saved');
  el.nameForm.querySelectorAll('input, button').forEach((n) => (n.disabled = false));
  el.formMsg.textContent = '';
  el.nameInput.value = localStorage.getItem(NAME_KEY) ?? '';
  el.result.classList.remove('hidden');
  el.result.scrollTop = 0;
  loadBoard(el.resultBoard);
}

async function saveScore(ev) {
  ev.preventDefault();
  const name = el.nameInput.value.trim();
  if (!name) return;
  const controlsInForm = el.nameForm.querySelectorAll('input, button');
  controlsInForm.forEach((n) => (n.disabled = true));
  try {
    const saved = await api.saveScore(state.game.id, name);
    localStorage.setItem(NAME_KEY, saved.name);
    el.nameForm.classList.add('saved');
    el.formMsg.textContent = `Sparat! Du ligger på plats ${saved.rank}.`;
    loadBoard(el.resultBoard, saved.id);
  } catch (err) {
    el.formMsg.textContent = err.message;
    controlsInForm.forEach((n) => (n.disabled = false));
  }
}

async function loadBoard(list, highlightId) {
  try {
    const rows = await api.leaderboard(list === el.startBoard ? 10 : 20);
    if (rows.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'Inga resultat än. Bli först!';
      list.replaceChildren(li);
      return;
    }
    list.replaceChildren(
      ...rows.map((r, i) => {
        const li = document.createElement('li');
        if (r.id === highlightId) li.className = 'me';
        const rank = document.createElement('span');
        rank.className = 'rank';
        rank.textContent = i + 1;
        const name = document.createElement('span');
        name.className = 'name';
        name.textContent = r.name;
        const correct = document.createElement('span');
        correct.className = 'detail';
        correct.textContent = `${r.correct}/10`;
        const score = document.createElement('span');
        score.className = 'pts';
        score.textContent = r.score;
        li.append(rank, name, correct, score);
        return li;
      })
    );
  } catch {
    list.replaceChildren(Object.assign(document.createElement('li'), { className: 'empty', textContent: 'Kunde inte ladda topplistan.' }));
  }
}

let toastTimer = 0;
function toast(message) {
  el.toast.textContent = message;
  el.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 4000);
}

// --- Start ------------------------------------------------------------------

el.startBtn.addEventListener('click', startGame);
el.againBtn.addEventListener('click', startGame);
el.nameForm.addEventListener('submit', saveScore);
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && state.phase === 'reveal' && !el.feedback.classList.contains('hidden')) {
    e.preventDefault();
    el.nextBtn.click();
  }
});

loadBoard(el.startBoard);
api
  .map()
  .then(({ topology, extra }) => {
    features = [...feature(topology, topology.objects.countries).features, ...extra];
    world.setMap(topology, extra);
    world.setFeatures(features);
    el.startBtn.disabled = false;
    el.startBtn.textContent = 'Starta';
  })
  .catch(() => {
    el.startBtn.textContent = 'Kunde inte ladda kartan';
  });
