/*
 * Fake Socket.IO client for the end-to-end tests: a small simulated Grbl
 * machine behind the cncjs socket events the tablet uses.
 *
 * Query parameters of the page choose the scenario:
 *   mock=idle|alarm|lost|fail|running|paused  state after connecting (lost: the port drops after 0.4 s; fail: opening fails)
 *   units=in                                  start in G20
 *   axes=4                                    report an A axis (5, 6: B, C)
 *   joberror=N                                line N of a job is refused with error:22
 *   probe=fail|silent|late|blip               how G38.2 touches behave (default: a touch 60 % of the way)
 *
 * What the tablet sent is recorded for the tests:
 *   window.__writes    lines sent with 'writeln'
 *   window.__cmds      'command' calls, as arrays
 *   window.__commands  'command' calls, as text
 *   window.__fed       probe lines the simulated feeder ran, with expressions filled in
 *   window.__sockets   the sockets, e.g. to call disconnectForTest()
 *   window.__ioOptions the options of each io.connect() call, e.g. its path
 * window.__probePin = true turns the probe input on (seen with the next status report).
 */
(function () {
  // The cncjs root this client was served from, e.g. '/cnc/' behind a proxy: the API is next to it.
  var base = (document.currentScript && document.currentScript.src || '/socket.io/socket.io.js').replace(/socket\.io\/socket\.io\.js.*$/, '');
  window.__ioOptions = [];
  var params = new URLSearchParams(location.search);
  var scenario = params.get('mock') || 'idle';
  window.__cmds = [];
  window.__sockets = [];
  var mpos = { x: -137.5, y: -95.75, z: -3 }, wco = { x: -150, y: -100, z: -8 }, wcs = 'G54';
  var units = params.get('units') === 'in' ? 'G20' : 'G21';
  var axisCount = Number(params.get('axes') || 3);
  ['a', 'b', 'c'].slice(0, Math.max(0, axisCount - 3)).forEach(function (k, i) { mpos[k] = 45 * (i + 1); wco[k] = 0; });
  var activeState = { alarm: 'Alarm', hold: 'Hold', door: 'Door', running: 'Run', paused: 'Hold' }[scenario] || 'Idle'; var subState = 0;
  var ov = [100, 100, 100];
  var job = { name: '', text: '', total: 0, received: 0, workflow: 'idle', startTime: 0, finishTime: 0, holdReason: null, timer: 0, m6: -1 };
  function senderStatus(sock) {
    var now = Date.now();
    var elapsed = job.startTime ? (job.finishTime || now) - job.startTime : 0;
    var remaining = job.received > 0 && !job.finishTime ? elapsed / job.received * (job.total - job.received) : 0;
    sock.receive('sender:status', { name: job.name, total: job.total, sent: Math.min(job.total, job.received + 8), received: job.received,
      startTime: job.startTime, finishTime: job.finishTime, elapsedTime: elapsed, remainingTime: remaining,
      hold: job.workflow === 'paused', holdReason: job.holdReason, size: job.text.length });
  }
  function setWorkflow(sock, state) { job.workflow = state; sock.receive('workflow:state', state); }
  function tick(sock) {
    if (job.workflow !== 'running') return;
    var step = Math.max(1, Math.round(job.total / 150 * ov[0] / 100));
    var next = Math.min(job.total, job.received + step);
    if (job.m6 >= 0 && job.received < job.m6 && next >= job.m6) {
      job.received = job.m6; job.holdReason = { data: 'M6', msg: 'T2 M6' }; activeState = 'Hold';
      setWorkflow(sock, 'paused'); report(sock); senderStatus(sock); return;
    }
    var errAt = Number(new URLSearchParams(location.search).get('joberror')) - 1;
    if (errAt >= 0 && !job.errored && job.received <= errAt && next > errAt) {
      job.errored = true; job.received = errAt;
      sock.receive('serialport:read', '> previous line (ln=' + (errAt + 1) + ')');
      sock.receive('serialport:read', 'error:22 (Undefined feed rate)');
      job.received = errAt + 1; job.holdReason = { err: true, msg: 'error:22 (Undefined feed rate)' }; activeState = 'Hold';
      setWorkflow(sock, 'paused'); report(sock); senderStatus(sock); return;
    }
    job.received = next;
    mpos.x = wco.x + (job.received % 40) * 2; mpos.y = wco.y + Math.floor(job.received / 40) % 30 * 2;
    if (job.received >= job.total) { job.finishTime = Date.now(); activeState = 'Idle'; setWorkflow(sock, 'idle'); }
    report(sock); senderStatus(sock);
  }
  function consoleReply(line) {
    var u = line.trim().toUpperCase();
    if (u === '$G') return ['[GC:G0 ' + wcs + ' G17 ' + units + ' G90 G94 M5 M9 T1 F0 S0]', 'ok'];
    if (u === '$#') return ['[G54:-150.000,-100.000,-8.000]', '[G55:0.000,0.000,0.000]', '[TLO:0.000]', '[PRB:0.000,0.000,0.000:0]', 'ok'];
    if (u === '$$') return ['$100=800.000', '$110=3000.000', '$130=300.000', '$131=300.000', '$132=80.000', 'ok'];
    if (u === '$I') return ['[VER:1.1h.20190825:]', '[OPT:V,15,128]', 'ok'];
    if (/^G1\b/.test(u) && !/F/.test(u)) return ['error:22'];
    if (/^G7\b/.test(u)) return ['error:20'];
    if (activeState === 'Alarm' && !/^\$/.test(u)) return ['error:9'];
    return ['ok'];
  }
  function report(sock) {
    var fx = function (v) { return v.toFixed(3); };
    var mp = {}, wp = {};
    Object.keys(mpos).forEach(function (k) { mp[k] = fx(mpos[k]); wp[k] = fx(mpos[k] - wco[k]); });
    sock.receive('controller:state', 'Grbl', { status: { activeState: activeState, subState: subState,
      mpos: mp, wpos: wp, ov: ov.slice(), pinState: window.__probePin ? 'P' : '',
      feedrate: job.workflow === 'running' ? 600 * ov[0] / 100 : 0, spindle: job.workflow === 'idle' ? 0 : 12000 * ov[2] / 100 },
      parserstate: { modal: { motion: job.workflow === 'running' ? 'G1' : 'G0', wcs: wcs, plane: 'G17', units: units, distance: 'G90', feedrate: 'G94',
        spindle: job.workflow === 'idle' ? (window.__sp ? 'M3' : 'M5') : 'M3', coolant: job.workflow === 'idle' ? (window.__cool || 'M9') : 'M9' }, tool: job.received > job.m6 && job.m6 >= 0 ? '2' : '1',
        feedrate: job.workflow === 'idle' ? '0' : '600', spindle: job.workflow === 'idle' ? String(window.__sp || 0) : '12000' } });
  }
  function runLine(line) {
    var sp = /^M3 S(\d+)/.exec(line); if (sp) window.__sp = Number(sp[1]);
    if (/^M5/.test(line)) window.__sp = 0;
    if (/^M[789]$/.test(line)) window.__cool = line;
    var m;
    if ((m = /^\$J=G91 G21 (.*) F/.exec(line))) {
      m[1].split(' ').forEach(function (w) { mpos[w[0].toLowerCase()] += Number(w.slice(1)); });
    } else if ((m = /^G10 L20 P\d (.*)$/.exec(line))) {
      m[1].split(' ').forEach(function (w) { var a = w[0].toLowerCase(); wco[a] = mpos[a] - Number(w.slice(1)); });
    } else if ((m = /^G0 (.*)$/.exec(line))) {
      m[1].split(' ').forEach(function (w) { var a = w[0].toLowerCase(); mpos[a] = wco[a] + Number(w.slice(1)); });
    } else if (/^G5[4-9]$/.test(line)) { wcs = line; }
    else if (/^G2[01]$/.test(line)) { units = line; }
  }
  // Runs a probe sequence like the cncjs feeder: one line at a time, % lines
  // and [expr] evaluated with global and params.PRB; each G38.2 touches 60 %
  // of the way (or fails with ?probe=fail).
  window.__probeGlobal = {};
  var prb = { x: '0.000', y: '0.000', z: '0.000', result: 0 };
  function probeSequence(sock, lines) {
    var global = window.__probeGlobal, params = { PRB: prb }, alarmed = false, i = 0; window.__feederStopped = false;
    var ev = function (expr) { return Function('global', 'params', 'return (' + expr + ');')(global, params); };
    function next() {
      if (i >= lines.length || window.__feederStopped) { window.__probing = false; if (activeState === 'Run') activeState = 'Idle'; report(sock); return; }
      if (activeState === 'Hold') { setTimeout(next, 100); return; }
      window.__probing = true; if (activeState === 'Idle') activeState = 'Run';
      var line = lines[i++].trim();
      if (!line || line[0] === ';') return next();
      if (line === '%params.PRB.result=0') { prb.result = 0; params.PRB = prb; return next(); }
      if (line.indexOf('%global.') === 0) { var at = line.indexOf('='); global[line.slice(8, at)] = ev(line.slice(at + 1)); return next(); }
      line = line.replace(/\[([^\]]+)\]/g, function (m, e) { return String(ev(e)); });
      (window.__fed = window.__fed || []).push(line);
      sock.receive('serialport:write', line + '\n', { source: 'feeder' });
      var out = [];
      var m;
      if (alarmed) out.push('error:9');
      else if ((m = /G38\.2 ([XYZ])(-?[\d.]+) F/.exec(line))) {
        if (params.get && false) {}
        var pmode = new URLSearchParams(location.search).get('probe');
        if (pmode === 'fail') { activeState = 'Alarm'; alarmed = true; out.push('ALARM:5'); }
        else if (pmode === 'blip') {
          // Like the user's simulator: ok at once, a short Idle mid-move, the contact at the end of the move.
          mpos[m[1].toLowerCase()] += Number(m[2]) * 0.6;
          var atEnd = { x: mpos.x.toFixed(3), y: mpos.y.toFixed(3), z: mpos.z.toFixed(3) };
          out.push('ok'); activeState = 'Run';
          setTimeout(function () { activeState = 'Idle'; report(sock); }, 300);
          setTimeout(function () { activeState = 'Run'; report(sock); }, 700);
          setTimeout(function () { sock.receive('serialport:read', '[PRB:' + atEnd.x + ',' + atEnd.y + ',' + atEnd.z + ':1]'); activeState = 'Idle'; report(sock); }, 3000);
        }
        else if (pmode === 'silent' || pmode === 'late') {
          // Like the user's simulator: ok at once, the contact reported later (late) or never (silent).
          mpos[m[1].toLowerCase()] += Number(m[2]) * 0.6;
          var later = { x: mpos.x.toFixed(3), y: mpos.y.toFixed(3), z: mpos.z.toFixed(3) };
          out.push('ok');
          if (pmode === 'late') setTimeout(function () { sock.receive('serialport:read', '[PRB:' + later.x + ',' + later.y + ',' + later.z + ':1]'); }, 400);
        } else {
          mpos[m[1].toLowerCase()] += Number(m[2]) * 0.6;
          prb = { x: mpos.x.toFixed(3), y: mpos.y.toFixed(3), z: mpos.z.toFixed(3), result: 1 }; params.PRB = prb;
          out.push('[PRB:' + prb.x + ',' + prb.y + ',' + prb.z + ':1]', 'ok');
        }
      } else if ((m = /^G91 G[01] ([XYZ])(-?[\d.]+)/.exec(line))) { mpos[m[1].toLowerCase()] += Number(m[2]); out.push('ok'); }
      else if ((m = /^G90 G53 G0 ([XYZ])(\S+)/.exec(line))) { if (isNaN(Number(m[2]))) out.push(/silent|late|blip/.test(location.search) ? 'ok' : 'error:2'); else { mpos[m[1].toLowerCase()] = Number(m[2]); out.push('ok'); } }
      else if ((m = /^G10 L2 P\d (.*)$/.exec(line))) {
        var bad = false; m[1].split(' ').forEach(function (w) { if (isNaN(Number(w.slice(1)))) bad = true; });
        if (bad) out.push('error:2'); else { m[1].split(' ').forEach(function (w) { wco[w[0].toLowerCase()] = Number(w.slice(1)); }); out.push('ok'); }
      } else out.push('ok');
      setTimeout(function () { out.forEach(function (r) { sock.receive('serialport:read', r); }); report(sock); setTimeout(next, 120); }, 40);
    }
    next();
  }
  var io = function () { return io.connect(); };
  window.io = io;
  io.connect = function (url, options) {
      window.__ioOptions.push(options || {});
      var handlers = {};
      var s = {
        connected: false,
        on: function (n, h) { (handlers[n] = handlers[n] || []).push(h); },
        disconnectForTest: function () { s.connected = false; s.receive('disconnect', 'transport close'); },
        receive: function (n) { var a = [].slice.call(arguments, 1); (handlers[n] || []).forEach(function (h) { h.apply(null, a); }); },
        emit: function (n) {
          var a = [].slice.call(arguments, 1);
          if (n === 'list') setTimeout(function () { s.receive('serialport:list', [
            { port: '/dev/ttyUSB0', manufacturer: 'AnoleX 3030 Pro', inuse: false },
            { port: '/dev/ttyAMA0', manufacturer: '', inuse: false }, { port: '/dev/ttyACM0', manufacturer: 'Arduino (www.arduino.cc)', inuse: true }]); }, 50);
          if (n === 'open') { var cb = a[2]; setTimeout(function () {
            if (scenario === 'fail') { s.receive('serialport:error', { err: {}, port: a[0] }); cb({}); return; }
            cb(null);
            s.receive('serialport:open', { port: a[0], baudrate: a[1].baudrate, controllerType: a[1].controllerType });
            s.receive('serialport:read', 'Grbl 1.1h [\'$\' for help]');
            if (scenario === 'alarm') { s.receive('serialport:read', 'ALARM:1'); s.receive('serialport:read', '[MSG:Reset to continue]'); }
            s.receive('controller:settings', 'Grbl', { version: '1.1h', parameters: {}, settings: { '$22': '1', '$30': '24000', '$31': '0', '$130': '300.000', '$131': '300.000', '$132': '80.000' } });
            report(s);
            if (scenario === 'running' || scenario === 'paused') s.receive('workflow:state', scenario);
          }, 100); }
          if (n === 'close') { var ccb = a[1]; setTimeout(function () {
            s.receive('serialport:close', { port: a[0], inuse: false, lost: false });
            s.receive('serialport:change', { port: a[0], inuse: false });
            ccb(null);
          }, 50); }
          if (n === 'writeln') {
            window.__writes = (window.__writes || []).concat([a[1]]);
            s.receive('serialport:write', a[1] + '\n', { source: 'client' });
            runLine(a[1]);
            var wreply = consoleReply(a[1]);
            setTimeout(function () { wreply.forEach(function (r) { s.receive('serialport:read', r); }); setTimeout(function () { report(s); }, 5); }, 15);
          }
          if (n === 'command') {
            window.__cmds.push(a.slice(1));
            if (a[1] === 'gcode' && /G38\.2/.test([].concat(a[2]).join('\n'))) { probeSequence(s, [].concat(a[2])); }
            else if (a[1] === 'gcode') {
              [].concat(a[2]).join('\n').split('\n').filter(Boolean).forEach(function (line) {
                s.receive('serialport:write', line + '\n', { source: 'feeder' });
                runLine(line);
                var reply = consoleReply(line);
                setTimeout(function () { reply.forEach(function (r) { s.receive('serialport:read', r); }); }, 15);
              });
              setTimeout(function () { report(s); }, 20);
            }
            if (a[1] === 'macro:run') {
              fetch(base + 'api/macros').then(function (r) { return r.json(); }).then(function (d) {
                var m = d.records.find(function (x) { return x.id === a[2]; });
                window.__macroContext = a[3];
                m.content.split('\n').filter(Boolean).forEach(function (line) {
                  s.receive('serialport:write', line + '\n', { source: 'feeder' }); runLine(line);
                  setTimeout(function () { s.receive('serialport:read', 'ok'); }, 15);
                });
              });
            }
            if (a[1] === 'homing') { mpos = { x: 0, y: 0, z: 0 }; activeState = 'Idle'; setTimeout(function () { report(s); }, 20); }
            if (a[1] === 'unlock') { s.receive('serialport:read', '[MSG:Caution: Unlocked]'); s.receive('serialport:read', 'ok'); activeState = 'Idle'; setTimeout(function () { report(s); }, 20); }
            if (a[1] === 'watchdir:load') {
              var file = a[2], done = a[3];
              fetch(base + 'api/watch/file?file=' + encodeURIComponent(file)).then(function (r) { return r.json(); }).then(function (d) {
                var lines = d.data.split('\n').filter(function (l) { return l.trim().length > 0; });
                job = { name: file, text: d.data, total: lines.length, received: 0, workflow: 'idle', startTime: 0, finishTime: 0, holdReason: null, timer: job.timer,
                  m6: lines.findIndex(function (l) { return /M6/.test(l); }) };
                s.receive('gcode:load', file, d.data, {}); senderStatus(s); done(null);
              });
            }
            if (a[1] === 'gcode:unload') { job.name = ''; job.text = ''; job.total = 0; job.received = 0; job.startTime = 0; job.finishTime = 0; s.receive('gcode:unload'); senderStatus(s); }
            if (a[1] === 'gcode:start') { job.received = 0; job.errored = false; job.startTime = Date.now(); job.finishTime = 0; job.holdReason = null; activeState = 'Run';
              setWorkflow(s, 'running'); clearInterval(job.timer); job.timer = setInterval(function () { tick(s); }, 100); report(s); senderStatus(s); }
            if (a[1] === 'gcode:pause') { activeState = 'Hold'; job.holdReason = null; setWorkflow(s, 'paused'); report(s); senderStatus(s); }
            if (a[1] === 'gcode:resume') { activeState = 'Run'; job.holdReason = null; setWorkflow(s, 'running'); report(s); senderStatus(s); }
            if (a[1] === 'gcode:stop') { clearInterval(job.timer); activeState = 'Idle'; job.received = 0; job.startTime = 0; job.holdReason = null; setWorkflow(s, 'idle'); report(s); senderStatus(s); }
            if (a[1] === 'feedOverride') { ov[0] = a[2] === 0 ? 100 : Math.max(10, Math.min(200, ov[0] + a[2])); report(s); }
            if (a[1] === 'spindleOverride') { ov[2] = a[2] === 0 ? 100 : Math.max(10, Math.min(200, ov[2] + a[2])); report(s); }
            if (a[1] === 'rapidOverride') { ov[1] = a[2] || 100; report(s); }
            window.__commands = (window.__commands || []).concat([a.slice(1).filter(function (x) { return typeof x !== 'function'; }).join(' ')]);
            if (a[1] === 'feedhold' && activeState !== 'Idle' && activeState !== 'Alarm') { activeState = 'Hold'; subState = 1; report(s); setTimeout(function () { subState = 0; report(s); }, 400); }
            if (a[1] === 'feedhold' && activeState === 'Idle' && window.__probing) { activeState = 'Hold'; subState = 1; report(s); setTimeout(function () { subState = 0; report(s); }, 400); }
            if (a[1] === 'feeder:stop') { window.__feederStopped = true; }
            if (a[1] === 'reset') { var wasMoving = activeState === 'Run' || (activeState === 'Hold' && subState === 1); activeState = wasMoving ? 'Alarm' : 'Idle'; subState = 0; units = 'G21'; wcs = 'G54';
              s.receive('serialport:read', 'Grbl 1.1h [\'$\' for help]'); if (wasMoving) s.receive('serialport:read', 'ALARM:3'); report(s); }
            if (a[1] === 'cyclestart') { activeState = 'Idle'; setTimeout(function () { report(s); }, 20); }
          }
        },
        removeAllListeners: function () { handlers = {}; },
        disconnect: function () {}
      };
      setTimeout(function () {
        s.receive('connect');
        s.receive('startup', { loadedControllers: ['Grbl', 'Marlin', 'Smoothie', 'TinyG'], baudrates: [], ports: [{ path: '/dev/ttyUSB0', manufacturer: 'AnoleX 3030 Pro' }] });
        if (scenario === 'lost') setTimeout(function () { s.receive('serialport:close', { port: '/dev/ttyUSB0', lost: true }); }, 400);
      }, 50);
      window.__sockets.push(s);
      return s;
  };
})();
