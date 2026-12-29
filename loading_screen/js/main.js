"use sctrict";

var isGmod = false;
var isTest = false;
var totalFiles = 50;
var totalCalled = false;
var percentage = 0;

/**
 * Gmod Called functions
 */
function GameDetails(
  servername,
  serverurl,
  mapname,
  maxplayers,
  steamid,
  gamemode
) {
  debug("GameDetails called");
  isGmod = true;
  if (!isTest) {
    loadAll();
  }
}

function SetFilesTotal(total) {
  debug("SetFilesTotal called total: " + total);
  totalCalled = true;
  totalFiles = total;
}

function SetFilesNeeded(needed) {
  debug("SetFilesNeeded called needed: " + needed);
  if (totalCalled) {
    var sPercentage = 100 - Math.round((needed / totalFiles) * 100);
    percentage = sPercentage;
    setLoad(sPercentage);
  }
}

function DownloadingFile(filename) {
  filename = filename.replace("'", "").replace("?", "");
  debug("DownloadingFile called '" + filename + "'");
}

var allow_increment = true;
function SetStatusChanged(status) {
  debug("SetStatusChanged called '" + status + "'");
  if (status === "Workshop Complete") {
    allow_increment = false;
    setLoad(80);
  } else if (status === "Client info sent!") {
    allow_increment = false;
    setLoad(95);
  } else if (status === "Starting Lua...") {
    setLoad(100);
  } else {
    if (allow_increment) {
      percentage = percentage + 0.1;
      setLoad(percentage);
    }
  }
}

/**
 * External Functions
 */
function loadAll() {
  $("main").fadeIn();
}

function setLoad(percentage) {
  debug(percentage + "%");
  var p = Math.max(0, Math.min(100, percentage));
  $(".ring-fill").css("stroke-dashoffset", 131.95 * (1 - p / 100));
}

function debug(message) {
  if (Config.enableDebug) {
    console.log(message);
  }
}

/**
 * Models
 */
var currentModel = -1;
var nextModel = -1;
var nextReady = false;
var waitingForNext = true; // the first model waits for its first sheet
var nextRequested = false;
var modelUid = 0;

function pickModel() {
  var index;
  do {
    index = Math.floor(Math.random() * Config.models.length);
  } while (Config.models.length > 1 && index === currentModel);
  return index;
}

// numbers are pixels as measured at 1920x1080 and scale with the screen width;
// strings like "5%" or "2vw" are used exactly as written
function cssLen(v) {
  if (v === undefined || v === null) return "0px";
  return typeof v === "number" ? "calc(var(--u) * " + v + ")" : v;
}

// turn every entry into { parts: [...], offsetX, ... }
function normalizeModels() {
  var out = [];
  for (var k = 0; k < Config.models.length; k++) {
    var src = Config.models[k];
    var parts = src instanceof Array ? src : [src];
    var f = parts[0];
    out.push({
      parts: parts, offsetX: f.offsetX, offsetY: f.offsetY,
      scale: f.scale, aspect: f.aspect, duration: f.duration, trim: f.trim
    });
  }
  Config.models = out;
}

// frames actually played, time per frame, total time for one run of the sequence
function modelTimes(m) {
  var played = 0;
  for (var i = 0; i < m.parts.length; i++) played += m.parts[i].frames;
  played -= (m.trim === undefined ? 1 : m.trim); // default skips the final frame
  var ft = m.duration ? m.duration / played : (Config.frameTime || 0.059);
  return { played: played, ft: ft, total: played * ft };
}

// runs once per model: creates its layer and sheets, and keeps them
function buildModel(m) {
  m.t = modelTimes(m);

  // map every played frame to its sheet and to its position inside that sheet
  m.partOf = [];
  m.xOf = [];
  for (var k = 0; k < m.parts.length; k++) {
    var n = m.parts[k].frames;
    for (var i = 0; i < n && m.partOf.length < m.t.played; i++) {
      m.partOf.push(k);
      m.xOf.push(n > 1 ? (i / (n - 1)) * 100 : 0);
    }
  }
  m.ready = []; // m.ready[k] is true once sheet k is attached to the page

  var $layer = $('<div class="model-layer"></div>').css({
    "height": "calc(var(--size) / " + (m.aspect || 10 / 9) + ")",
    "opacity": 0.001 // faint, not 0, so the browser keeps its textures
  });
  $layer[0].style.setProperty("--scale", m.scale || 1);

  var moveTo = "translate(" + cssLen(m.offsetX) + ", " + cssLen(m.offsetY) + ")";
  m.$parts = [];
  for (var j = 0; j < m.parts.length; j++) {
    var $part = $('<div class="sprite"></div>').css({
      "background-size": m.parts[j].frames * 100 + "% 100%",
      "transform": moveTo
    });
    $part.appendTo($layer);
    m.$parts.push($part);
  }
  // the first sheet is already downloaded
  m.$parts[0].css("background-image", 'url("assets/gifs/' + m.parts[0].file + '")');
  m.ready[0] = true;

  $layer.appendTo("main");
  m.$layer = $layer;
}

// ---------- frame player ----------
// The frame shown is picked by a script instead of by CSS keyframes. CSS keeps
// running on its own clock even when the page is lagging, so it can move into a
// sheet before that sheet has been attached, and the model vanishes. This player
// only ever shows a frame whose sheet is ready; if it isn't, the last frame
// stays on screen until it is.
var playback = null;

function nowMs() {
  return window.performance && performance.now ? performance.now() : Date.now();
}

function nextTick(fn) {
  if (window.requestAnimationFrame) window.requestAnimationFrame(fn);
  else setTimeout(fn, 16);
}

function stopPlayback() {
  if (!playback) return;
  playback.alive = false;
  var m = playback.m;
  for (var k = 0; k < m.$parts.length; k++) m.$parts[k].removeClass("on");
  playback = null;
}

function startPlayback(m) {
  stopPlayback();
  var pb = { m: m, alive: true };
  playback = pb;

  var t0 = nowMs();
  var frameMs = m.t.ft * 1000;
  var loopMs = m.t.total * 1000;
  var shown = -1, active = -1, holding = -1;

  function tick() {
    if (!pb.alive) return;
    var f = Math.floor(((nowMs() - t0) % loopMs) / frameMs);
    if (f >= m.t.played) f = m.t.played - 1;
    if (f !== shown) {
      var k = m.partOf[f];
      if (m.ready[k]) {
        if (k !== active) {
          if (active >= 0) m.$parts[active].removeClass("on");
          m.$parts[k].addClass("on");
          active = k;
        }
        m.$parts[k][0].style.backgroundPosition = m.xOf[f] + "% 0%";
        shown = f;
        m.shownFrame = f;
        holding = -1;
      } else if (holding !== k) {
        holding = k;
        debug("sheet " + (k + 1) + " is not ready yet, holding the last frame");
      }
    }
    nextTick(tick);
  }
  tick();
}

// ---------- quiet-window job queue ----------
// Heavy main-thread work (building a model, attaching a sheet) waits for a quiet
// window so it never lands in the middle of a fade. Work for the model that is
// currently on screen is never held back, because it is needed on time.
var jobs = [];
var jobTimer = null;
var quiet = true; // true while nothing visible is fading
var quietOnTimer = null;
var quietOffTimer = null;

function currentModelObj() {
  return currentModel >= 0 ? Config.models[currentModel] : null;
}

function jobGap() {
  return Config.jobGap === undefined ? 100 : Config.jobGap;
}

function queueJob(m, fn) {
  jobs.push({ m: m, fn: fn });
  runJobs();
}

// runs one job at a time, with a pause between them
function runJobs() {
  if (jobTimer) return;
  var cur = currentModelObj();
  var pick = -1;
  for (var i = 0; i < jobs.length; i++) {
    if (quiet || jobs[i].m === cur) { pick = i; break; }
  }
  if (pick < 0) return;
  var job = jobs.splice(pick, 1)[0];
  jobTimer = setTimeout(function () {
    jobTimer = null;
    if (!(quiet || job.m === currentModelObj())) { // the window closed meanwhile
      jobs.unshift(job);
      return;
    }
    job.fn();
    runJobs();
  }, jobGap());
}

// ---------- downloading (network only, no DOM work) ----------
function downloadFirst(m, cb) {
  if (m.firstImg) { cb(); return; }
  var first = m.parts[0];
  var url = "assets/gifs/" + first.file;
  var img = new Image();
  img.onload = function () {
    m.firstImg = img; // keep the reference so the browser doesn't drop it
    if (!m.aspect) {
      m.aspect = (img.naturalWidth / first.frames) / img.naturalHeight;
    }
    cb();
  };
  img.onerror = function () {
    debug("Model failed to load: " + url);
  };
  img.src = url;
}

// download sheets 2..n; attaching each one to the page is queued as a job
function startRest(m, done) {
  if (m.allLoaded) { if (done) done(); return; }
  m.doneCbs = m.doneCbs || [];
  if (done) m.doneCbs.push(done);
  if (m.restStarted) return;
  m.restStarted = true;

  var ahead = Math.max(1, Config.preloadAhead || 3);
  m.imgs = [m.firstImg]; // keep references so decoded sheets stay in memory
  var total = m.parts.length - 1; // sheet 0 is already loaded
  var nextIdx = 1, inFlight = 0, finished = 0;

  function complete() {
    m.allLoaded = true;
    var cbs = m.doneCbs;
    m.doneCbs = [];
    for (var c = 0; c < cbs.length; c++) cbs[c]();
  }
  if (total <= 0) { complete(); return; }

  function pump() {
    while (inFlight < ahead && nextIdx < m.parts.length) request(nextIdx++);
  }
  function finish() {
    inFlight--;
    finished++;
    if (finished >= total) { complete(); } else { pump(); }
  }
  function request(idx) {
    inFlight++;
    var p = m.parts[idx];
    var url = "assets/gifs/" + p.file;
    var img = new Image();
    var settled = false;
    function settle(ok) {
      if (settled) return;
      settled = true;
      if (ok) {
        queueJob(m, function () {
          if (!m.$layer) buildModel(m);
          m.$parts[idx].css("background-image", 'url("' + url + '")');
          m.ready[idx] = true;
        });
      }
      finish();
    }
    img.onload = function () {
      if (img.decode) {
        img.decode().then(function () { settle(true); }, function () { settle(true); });
      } else {
        settle(true);
      }
    };
    img.onerror = function () {
      debug("Model part failed to load: " + p.file);
      settle(false); // skip the broken sheet and keep going
    };
    img.src = url;
    m.imgs.push(img);
  }
  pump();
}

// ---------- choosing and starting models ----------
function prepareNext() {
  nextReady = false;
  nextModel = pickModel();
  var m = Config.models[nextModel];

  if (m.$layer) { // already built and kept warm
    nextReady = true;
    if (waitingForNext) {
      waitingForNext = false;
      startNext();
    }
    return;
  }

  downloadFirst(m, function () {
    nextReady = true;
    // building is heavy, so it waits for a quiet window (startNext builds it itself if needed)
    queueJob(m, function () { if (!m.$layer) buildModel(m); });
    // download the rest only once the model on screen has everything it needs
    var cur = currentModelObj();
    if (!cur || cur.allLoaded) startRest(m);
    if (waitingForNext) {
      waitingForNext = false;
      startNext();
    }
  });
}

function requestNext() {
  if (nextRequested) return;
  nextRequested = true;
  prepareNext();
}

function warmNext() {
  var n = Config.models[nextModel];
  if (n && n.firstImg) startRest(n);
}

function startNext() {
  var index = nextModel;
  var m = Config.models[index];
  if (!m.$layer) buildModel(m); // fallback if no quiet window came before this

  var D = m.t.total;
  var loops = Config.modelLoops === undefined ? 4 : Config.modelLoops;
  var total, fadeTime, outDelay;
  if (loops <= 0) {
    total = D;
  } else {
    loops = Math.max(2, loops);
    total = loops * D;
  }
  fadeTime = Config.fadeTime !== undefined ? Config.fadeTime : (loops <= 0 ? D / 2 : D);
  fadeTime = Math.min(fadeTime, total / 2);
  outDelay = total - fadeTime;

  nextReady = false;
  waitingForNext = false;
  nextRequested = false;

  var $layer = m.$layer;

  // restart the fade, and start the frame player on the same tick
  $layer.css("animation", "none");
  $layer[0].offsetWidth; // force a reflow so the fade restarts
  $layer.css(
    "animation",
    "fadein " + fadeTime + "s linear forwards, " +
    "fadeout " + fadeTime + "s linear " + outDelay + "s forwards"
  );
  startPlayback(m);

  currentModel = index;

  // quiet window: after the fade-in ends, until just before the fade-out starts
  var margin = jobGap() + 150;
  var openAt = fadeTime * 1000 + margin;
  var closeAt = outDelay * 1000 - margin;
  clearTimeout(quietOnTimer);
  clearTimeout(quietOffTimer);
  quiet = false;
  if (closeAt - openAt > 400) { // only if the window is long enough to be useful
    quietOnTimer = setTimeout(function () { quiet = true; runJobs(); }, openAt);
    quietOffTimer = setTimeout(function () { quiet = false; }, closeAt);
  }

  function onEnd(e) {
    if (e.target !== this || e.originalEvent.animationName !== "fadeout") return;
    $layer.off("animationend webkitAnimationEnd", onEnd);
    // back to the faint idle state, but still in the page with its textures
    $layer.css("animation", "none");
    stopPlayback();
    quiet = true; // nothing is visible right now
    if (nextReady) {
      startNext();
    } else {
      waitingForNext = true;
      runJobs();
    }
  }
  $layer.on("animationend webkitAnimationEnd", onEnd);

  // line up the next model after one rotation (or at once if there are no loops),
  // or sooner if this model finishes downloading first
  setTimeout(requestNext, loops <= 0 ? 0 : D * 1000);
  startRest(m, function () {
    requestNext();
    warmNext();
  });
}

/**
 * Initial function
 */
$(document).ready(function () {
  if (Config.models && Config.models.length > 0) {
    normalizeModels();
    prepareNext(); // starts the first model as soon as its first sheet has downloaded
  }

  if (Config.tips && Config.tips.length > 0) {
    var pick = Config.tips[Math.floor(Math.random() * Config.tips.length)];
    $("#falloutbox").text(pick);
    $("#falloutbox").show();
    setInterval(function () {
      pick = Config.tips[Math.floor(Math.random() * Config.tips.length)];
      $("#falloutbox").text(pick);
    }, 15000);
  }

  // if it isn't loaded by gmod load manually
  setTimeout(function () {
    if (!isGmod) {
      debug("No Garry's mod testing..");
      isTest = true;
      loadAll();

      GameDetails(
        "Servername",
        "Serverurl",
        "Mapname",
        "Maxplayers",
        "SteamID",
        "Gamemode"
      );

      var totalTestFiles = 100;
      SetFilesTotal(totalTestFiles);

      var needed = totalTestFiles;
      setInterval(function () {
        if (needed > 0) {
          needed = needed - 1;
          SetFilesNeeded(needed);
          DownloadingFile("Filename " + needed);
        }
      }, 500);

      SetStatusChanged("Testing..");
    }
  }, 1000);
});
