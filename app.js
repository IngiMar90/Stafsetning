
const STORAGE_KEY = "hlusta_og_skrifa_pwa_v1";
const TEACHER_HASH = "63f2f42f5b1baafec52e980e76f6d0fbe4f1d25893b54a3dce28d93f69f5a4f5"; // 11112222
const DEFAULT_ROUNDS = 15;
const MAX_ATTEMPTS = 2;

const state = {
  db: {
    students: [],
    settings: { lastStudent: "", lastLevel: "1", lastRounds: DEFAULT_ROUNDS },
    bestTimes: {},
    results: []
  },
  data: null,
  session: null,
  currentIndex: 0,
  incorrectAttempts: 0
};

function normalizeCompare(text){
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}
function saveDB(){
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.db));
}
function loadDB(){
  try{
    const raw = localStorage.getItem(STORAGE_KEY);
    if(raw){
      const parsed = JSON.parse(raw);
      state.db = {
        students: parsed.students || [],
        settings: Object.assign({ lastStudent:"", lastLevel:"1", lastRounds:DEFAULT_ROUNDS }, parsed.settings || {}),
        bestTimes: parsed.bestTimes || {},
        results: parsed.results || []
      };
    }
  }catch(e){}
}
async function sha256(text){
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
function formatDate(iso){
  try{return new Date(iso).toLocaleString("is-IS");}catch{ return iso; }
}
function escapeHtml(s){
  return String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
}
function audioPath(filename){
  return "audio/" + filename;
}
function getSessionPool(level){
  return state.data.levels[level].pairs.slice();
}
function sampleWithoutReplacement(arr, n){
  const copy = arr.slice();
  for(let i=copy.length-1;i>0;i--){
    const j = Math.floor(Math.random()*(i+1));
    [copy[i],copy[j]]=[copy[j],copy[i]];
  }
  return copy.slice(0,n);
}
function appShell(content){
  document.getElementById("app").innerHTML = `<div class="shell">${content}</div>`;
}
function showHome(message=""){
  const students = state.db.students;
  const studentOptions = students.length
    ? students.map(s=>`<option value="${escapeHtml(s)}" ${s===state.db.settings.lastStudent?"selected":""}>${escapeHtml(s)}</option>`).join("")
    : `<option value="">-- enginn nemandi enn --</option>`;
  const levelOptions = Object.entries(state.data.levels).map(([id,info])=>
    `<option value="${id}" ${id===String(state.db.settings.lastLevel)?"selected":""}>${escapeHtml(info.label)}</option>`
  ).join("");
  appShell(`
    <div class="home card">
      <div class="title">Hlusta og skrifa</div>
      <div class="sub">Hlusta á orðið eða setninguna og skrifaðu það sem þú heyrir.</div>
      <div class="grid2">
        <div class="section">
          <h2>Nemi og stillingar</h2>
          <label class="label">Velja nemanda</label>
          <select id="studentSelect">${studentOptions}</select>
          <label class="label">Bæta við nýjum nemanda</label>
          <div class="row">
            <input id="newStudent" type="text" placeholder="Skrifa nafn nemanda">
            <button class="btn secondary" id="addStudentBtn">Bæta við</button>
          </div>
          <label class="label">Velja stig</label>
          <select id="levelSelect">${levelOptions}</select>
          <label class="label">Fjöldi dæma</label>
          <select id="roundsSelect">
            ${[5,10,15,20,25,30].map(n=>`<option value="${n}" ${Number(state.db.settings.lastRounds)===n?"selected":""}>${n}</option>`).join("")}
          </select>
          <div class="actions">
            <button class="btn primary big" id="startBtn">Byrja</button>
            <button class="btn secondary" id="teacherBtn">Kennari</button>
          </div>
          <div class="status ${message? 'info':''}" id="homeMsg">${escapeHtml(message)}</div>
        </div>
        <div class="section">
          <h2>Um hljóðskrár</h2>
          <p class="small">Mp3 skrárnar þurfa að vera í möppu sem heitir <strong>audio</strong> inni í sama PWA pakka.</p>
          <code class="path">hlusta_og_skrifa_pwa/
├── index.html
├── app.js
├── styles.css
├── manifest.json
├── sw.js
└── audio/
    ├── Á.mp3
    ├── Bak.mp3
    ├── ...
</code>
          <p class="small">Forritið notar nákvæmlega sömu skráarnöfn og voru í Python útgáfunni, bara án gömlu tölvuslóðarinnar.</p>
          <div class="list">
            <strong>Stig:</strong><br>
            ${Object.entries(state.data.levels).map(([id,info])=>`${escapeHtml(info.label)} — ${info.pairs.length} skrár`).join("<br>")}
          </div>
        </div>
      </div>
    </div>
  `);
  document.getElementById("addStudentBtn").onclick = addStudent;
  document.getElementById("startBtn").onclick = startQuiz;
  document.getElementById("teacherBtn").onclick = teacherLogin;
  document.getElementById("studentSelect").onchange = e => {
    state.db.settings.lastStudent = e.target.value;
    saveDB();
  };
}
function addStudent(){
  const input = document.getElementById("newStudent");
  const name = input.value.trim();
  if(!name){
    showHome("Skrifaðu nafn fyrst.");
    return;
  }
  if(!state.db.students.includes(name)){
    state.db.students.push(name);
    state.db.students.sort((a,b)=>a.localeCompare(b,"is"));
  }
  state.db.settings.lastStudent = name;
  saveDB();
  showHome(`Nemandi bættist við: ${name}`);
}
function startQuiz(){
  const student = document.getElementById("studentSelect").value.trim();
  if(!student){
    showHome("Veldu nemanda eða búðu til nýjan.");
    return;
  }
  const level = document.getElementById("levelSelect").value;
  const rounds = Number(document.getElementById("roundsSelect").value) || DEFAULT_ROUNDS;
  state.db.settings.lastStudent = student;
  state.db.settings.lastLevel = level;
  state.db.settings.lastRounds = rounds;
  saveDB();

  const pool = getSessionPool(level);
  const actualRounds = Math.min(rounds, pool.length);
  state.session = {
    playerName: student,
    level,
    rounds: actualRounds,
    pairList: sampleWithoutReplacement(pool, actualRounds),
    correctCount: 0,
    incorrectCount: 0,
    startTime: Date.now()
  };
  state.currentIndex = 0;
  state.incorrectAttempts = 0;
  showGame();
}
function currentPair(){
  return state.session.pairList[state.currentIndex];
}
function playCurrentAudio(){
  const pair = currentPair();
  if(!pair) return;
  const audio = new Audio(audioPath(pair.audio));
  audio.play().catch(()=> {
    setGameStatus("Gat ekki spilað hljóð. Athugaðu hvort mp3 skráin sé á réttum stað.", "bad");
  });
}
function showGame(){
  const levelInfo = state.data.levels[state.session.level];
  appShell(`
    <div class="game card">
      <div class="topbar">
        <div class="pill">${escapeHtml(state.session.playerName)} — ${escapeHtml(levelInfo.label)}</div>
        <div class="pill" id="progressLabel"></div>
      </div>
      <div class="prompt">Hlusta og skrifa</div>
      <div class="small">Ýttu á <strong>Spila aftur</strong> og skrifaðu það sem þú heyrir.</div>
      <div class="strict" id="strictLabel"></div>
      <div class="actions">
        <button class="btn secondary" id="playBtn">Spila aftur</button>
        <button class="btn secondary" id="homeBtn">Til baka</button>
      </div>
      <div class="answerBox">
        <input id="answerInput" type="text" placeholder="Skrifaðu svarið hér">
      </div>
      <div class="actions">
        <button class="btn primary" id="submitBtn">Senda inn</button>
      </div>
      <div class="status" id="gameStatus"></div>
    </div>
  `);
  document.getElementById("playBtn").onclick = playCurrentAudio;
  document.getElementById("homeBtn").onclick = ()=>showHome();
  const input = document.getElementById("answerInput");
  input.addEventListener("keydown", e => { if(e.key === "Enter") checkInput(); });
  document.getElementById("submitBtn").onclick = checkInput;
  loadNextWord();
  input.focus();
}
function setGameStatus(text, cls="info"){
  const el = document.getElementById("gameStatus");
  el.className = "status " + cls;
  el.textContent = text;
}
function loadNextWord(){
  if(state.currentIndex >= state.session.pairList.length){
    endQuiz();
    return;
  }
  state.incorrectAttempts = 0;
  document.getElementById("answerInput").value = "";
  setGameStatus("", "info");
  document.getElementById("progressLabel").textContent = `Dæmi ${state.currentIndex + 1} af ${state.session.pairList.length}`;
  if(String(state.session.level) === "5"){
    document.getElementById("strictLabel").textContent = "Athugaðu: stór stafur, bil og greinarmerki þurfa að vera rétt.";
  } else {
    document.getElementById("strictLabel").textContent = "";
  }
  playCurrentAudio();
  document.getElementById("answerInput").focus();
}
function checkInput(){
  const pair = currentPair();
  if(!pair) return;
  const userInput = document.getElementById("answerInput").value.trim();
  if(!userInput){
    setGameStatus("Sláðu inn svar áður en þú sendir það inn.", "bad");
    return;
  }
  const correctWord = pair.text;
  const isLevel5 = String(state.session.level) === "5";
  const isCorrect = isLevel5 ? (userInput === correctWord) : (normalizeCompare(userInput) === normalizeCompare(correctWord));

  if(isCorrect){
    state.session.correctCount += 1;
    state.currentIndex += 1;
    setGameStatus("Rétt!", "good");
    setTimeout(loadNextWord, 500);
  } else {
    state.incorrectAttempts += 1;
    state.session.incorrectCount += 1;
    if(state.incorrectAttempts >= MAX_ATTEMPTS){
      setGameStatus((isLevel5 ? "Rangt. Rétt setning er: " : "Rangt. Rétt orð er: ") + correctWord, "bad");
      state.currentIndex += 1;
      setTimeout(loadNextWord, 1200);
    } else {
      setGameStatus(isLevel5 ? "Rangt. Reyndu aftur. Mundu líka eftir stórum staf og greinarmerkjum." : "Rangt. Reyndu aftur.", "bad");
      const input = document.getElementById("answerInput");
      input.focus();
      input.select();
    }
  }
}
function endQuiz(){
  const totalTime = Math.round((Date.now() - state.session.startTime) / 1000);
  const entry = {
    player_name: state.session.playerName,
    level_id: state.session.level,
    level_name: state.data.levels[state.session.level].label,
    rounds: state.session.pairList.length,
    correct: state.session.correctCount,
    incorrect: state.session.incorrectCount,
    time_taken: totalTime,
    timestamp: new Date().toISOString()
  };
  state.db.results.push(entry);

  const key = `${state.session.playerName}|${state.session.level}|${state.session.pairList.length}`;
  const best = state.db.bestTimes[key];
  let newBest = false;
  if(best == null || totalTime < best){
    state.db.bestTimes[key] = totalTime;
    newBest = true;
  }
  saveDB();

  const summary = [
    `Tími: ${totalTime} sekúndur`,
    `Rétt svör: ${state.session.correctCount}`,
    `Röng svör: ${state.session.incorrectCount}`,
    `Besti tími á þessu stigi: ${state.db.bestTimes[key]} sekúndur`,
    newBest ? "",
    newBest ? "Nýtt met!" : ""
  ].join("\n");

  appShell(`
    <div class="game card">
      <div class="prompt">Lota lokið</div>
      <div class="summary">${escapeHtml(summary)}</div>
      <div class="actions">
        <button class="btn primary" id="againBtn">Ný lota</button>
        <button class="btn secondary" id="homeBtn">Heim</button>
      </div>
    </div>
  `);
  document.getElementById("againBtn").onclick = startQuiz;
  document.getElementById("homeBtn").onclick = ()=>showHome();
}
async function teacherLogin(){
  const password = prompt("Sláðu inn lykilorð fyrir kennarasvæði:");
  if(password == null) return;
  const digest = await sha256(password);
  if(digest !== TEACHER_HASH){
    alert("Rangt lykilorð.");
    return;
  }
  showTeacher();
}
function computeTeacherSummary(){
  const grouped = {};
  for(const row of state.db.results){
    const k = `${row.player_name}|${row.level_name}`;
    if(!grouped[k]) grouped[k] = { player: row.player_name, level: row.level_name, sessions:0, correct:0, incorrect:0, best: null };
    grouped[k].sessions++;
    grouped[k].correct += Number(row.correct||0);
    grouped[k].incorrect += Number(row.incorrect||0);
  }
  for(const [k, best] of Object.entries(state.db.bestTimes)){
    const [player, levelId] = k.split("|");
    const levelName = state.data.levels[levelId]?.label || `Stig ${levelId}`;
    const gk = `${player}|${levelName}`;
    if(!grouped[gk]) grouped[gk] = { player, level: levelName, sessions:0, correct:0, incorrect:0, best:null };
    if(grouped[gk].best == null || best < grouped[gk].best) grouped[gk].best = best;
  }
  return Object.values(grouped).sort((a,b)=> a.player.localeCompare(b.player,"is") || a.level.localeCompare(b.level,"is"));
}
function downloadCSV(){
  const headers = ["Nafn","Stig","Dæmi","Rétt","Rangt","Tími","Dagsetning"];
  const rows = state.db.results.map(r=>[
    r.player_name, r.level_name, r.rounds, r.correct, r.incorrect, r.time_taken, formatDate(r.timestamp)
  ]);
  const csv = [headers, ...rows].map(row=>row.map(v => `"${String(v).replaceAll('"','""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], {type:"text/csv;charset=utf-8;"});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "hlusta_og_skrifa_nidurstodur.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}
function showTeacher(){
  const summaryRows = computeTeacherSummary().map(r=>`
    <tr><td>${escapeHtml(r.player)}</td><td>${escapeHtml(r.level)}</td><td>${r.sessions}</td><td>${r.correct}</td><td>${r.incorrect}</td><td>${r.best ?? ""}</td></tr>
  `).join("");
  const resultRows = state.db.results.slice().reverse().map(r=>`
    <tr><td>${escapeHtml(r.player_name)}</td><td>${escapeHtml(r.level_name)}</td><td>${r.rounds}</td><td>${r.correct}</td><td>${r.incorrect}</td><td>${r.time_taken}</td><td>${escapeHtml(formatDate(r.timestamp))}</td></tr>
  `).join("");
  appShell(`
    <div class="teacher card">
      <div class="topbar">
        <div class="title" style="text-align:left;font-size:34px;margin:0">Kennarasvæði</div>
        <div class="actions">
          <button class="btn secondary" id="csvBtn">Sækja CSV</button>
          <button class="btn secondary" id="homeBtn">Heim</button>
        </div>
      </div>
      <div class="section">
        <h2>Samantekt</h2>
        <div class="tableWrap">
          <table>
            <thead><tr><th>Nafn</th><th>Stig</th><th>Lotur</th><th>Rétt</th><th>Rangt</th><th>Besti tími</th></tr></thead>
            <tbody>${summaryRows || "<tr><td colspan='6'>Engin gögn enn.</td></tr>"}</tbody>
          </table>
        </div>
      </div>
      <div class="section">
        <h2>Allar lotur</h2>
        <div class="tableWrap">
          <table>
            <thead><tr><th>Nafn</th><th>Stig</th><th>Dæmi</th><th>Rétt</th><th>Rangt</th><th>Tími</th><th>Dagsetning</th></tr></thead>
            <tbody>${resultRows || "<tr><td colspan='7'>Engin gögn enn.</td></tr>"}</tbody>
          </table>
        </div>
      </div>
    </div>
  `);
  document.getElementById("homeBtn").onclick = ()=>showHome();
  document.getElementById("csvBtn").onclick = downloadCSV;
}
async function init(){
  loadDB();
  const res = await fetch("data.json");
  state.data = await res.json();
  showHome();
  if("serviceWorker" in navigator){
    window.addEventListener("load", ()=> navigator.serviceWorker.register("sw.js").catch(()=>{}));
  }
}
init();
