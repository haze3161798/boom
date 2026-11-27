/* ==========================================
   霓虹踩地雷 — 遊戲功能
   棋盤畫面使用 three.js 繪製（3D 立體方塊）
   ========================================== */
(function () {
  'use strict';

  /* ---------- 難度設定 ---------- */
  var LEVELS = {
    easy:   { rows: 9,  cols: 9,  mines: 10 },
    medium: { rows: 16, cols: 16, mines: 40 }
  };

  var LONG_PRESS_MS = 450;   // 手機長按多久算插旗
  var RESULT_DELAY_MS = 900; // 結束後等動畫播完再跳出結算
  var TILE_HEIGHT = 0.4;     // 方塊未翻開時的高度
  var OPEN_SCALE = 0.3;      // 翻開後方塊壓扁成原本的幾倍高
  var MIN_CELL_PX = 30;      // 每格在螢幕上至少幾像素（太小不好點）

  // 數字 1～8 的霓虹色
  var NUMBER_COLORS = [
    '', '#00f0ff', '#39ff88', '#ff5c8a', '#b18cff',
    '#ffb347', '#4dffe1', '#ff2bd6', '#ffe94a'
  ];

  /* ---------- 畫面元素 ---------- */
  var boardEl = document.getElementById('board');
  var mineCountEl = document.getElementById('mineCount');
  var timerEl = document.getElementById('timer');
  var restartBtn = document.getElementById('restartBtn');
  var flagModeBtn = document.getElementById('flagModeBtn');
  var rulesBtn = document.getElementById('rulesBtn');
  var rulesModal = document.getElementById('rulesModal');
  var rulesCloseBtn = document.getElementById('rulesCloseBtn');
  var resultModal = document.getElementById('resultModal');
  var resultBox = resultModal.querySelector('.modal-box');
  var resultTitle = document.getElementById('resultTitle');
  var resultText = document.getElementById('resultText');
  var playAgainBtn = document.getElementById('playAgainBtn');
  var resultCloseBtn = document.getElementById('resultCloseBtn');
  var levelBtns = document.querySelectorAll('.level-btn');

  /* ---------- 確認 three.js 有載入、瀏覽器能畫 3D ---------- */
  function showBoardMessage(text) {
    boardEl.innerHTML = '';
    var p = document.createElement('p');
    p.className = 'board-message';
    p.textContent = text;
    boardEl.appendChild(p);
  }

  if (typeof THREE === 'undefined') {
    showBoardMessage('找不到 three.js 套件。請在專案資料夾開啟終端機，輸入 npm install 之後再重新整理網頁。');
    return;
  }

  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch (error) {
    showBoardMessage('這個瀏覽器無法顯示 3D 畫面，請改用新版的 Chrome、Edge 或 Firefox 開啟。');
    return;
  }

  /* ---------- three.js 場景、攝影機、燈光 ---------- */
  var canvas = renderer.domElement;
  canvas.setAttribute('aria-label', '踩地雷棋盤');
  boardEl.appendChild(canvas);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);

  scene.add(new THREE.AmbientLight(0x9988ff, 1.6));
  var mainLight = new THREE.DirectionalLight(0xffffff, 2.2);
  mainLight.position.set(4, 12, 6);
  scene.add(mainLight);
  var pinkLight = new THREE.DirectionalLight(0xff2bd6, 1.2);
  pinkLight.position.set(-8, 6, -4);
  scene.add(pinkLight);

  /* ---------- 共用的形狀與材質（所有格子共用，省資源） ---------- */
  var tileGeo = new THREE.BoxGeometry(0.9, TILE_HEIGHT, 0.9);
  tileGeo.translate(0, TILE_HEIGHT / 2, 0); // 讓方塊底部貼地，壓扁時往下縮
  var edgeGeo = new THREE.EdgesGeometry(tileGeo);
  var edgeMatClosed = new THREE.LineBasicMaterial({ color: 0x00f0ff });
  var edgeMatOpen = new THREE.LineBasicMaterial({ color: 0x33246e });

  var numberGeo = new THREE.PlaneGeometry(0.72, 0.72);
  numberGeo.rotateX(-Math.PI / 2); // 平躺在方塊上
  var numberMats = [];             // 數字貼圖，用到才產生

  var flagGeo = new THREE.ConeGeometry(0.22, 0.5, 4);
  var flagMat = new THREE.MeshStandardMaterial({ color: 0xffe94a, emissive: 0xffe94a, emissiveIntensity: 0.7 });
  var wrongFlagMat = new THREE.MeshStandardMaterial({ color: 0x55304a, emissive: 0xff3860, emissiveIntensity: 0.25 });

  var mineGeo = new THREE.IcosahedronGeometry(0.3, 0);
  var mineMat = new THREE.MeshStandardMaterial({ color: 0xff2bd6, emissive: 0xff2bd6, emissiveIntensity: 0.7, flatShading: true });
  var boomMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xff3860, emissiveIntensity: 1, flatShading: true });

  var raycaster = new THREE.Raycaster();
  var pointerNdc = new THREE.Vector2();

  /* ---------- 遊戲狀態 ---------- */
  var levelKey = 'easy';
  var rows = 0;
  var cols = 0;
  var mineTotal = 0;
  var cells = [];        // 每格的資料：{ mine, open, flag, count }
  var minesPlaced = false;
  var gameOver = false;
  var openedCount = 0;
  var flagCount = 0;
  var flagMode = false;
  var seconds = 0;
  var timerId = null;
  var resultTimeoutId = null;

  // 3D 物件
  var boardGroup = null; // 整個棋盤
  var tiles = [];        // 每格的方塊
  var flagObjs = [];     // 每格上的旗子（沒有就是 null）
  var mineObjs = [];     // 結束時顯示的地雷
  var boomObj = null;    // 踩到的那一顆
  var hoverIndex = -1;

  // 手機長按用
  var pressTimerId = null;
  var pressStartX = 0;
  var pressStartY = 0;
  var suppressClick = false;
  var lastFlagIndex = -1;
  var lastFlagTime = 0;

  /* ---------- 開新的一局 ---------- */
  function newGame() {
    var level = LEVELS[levelKey];
    rows = level.rows;
    cols = level.cols;
    mineTotal = level.mines;

    cells = [];
    minesPlaced = false;
    gameOver = false;
    openedCount = 0;
    flagCount = 0;
    seconds = 0;
    hoverIndex = -1;
    stopTimer();
    clearTimeout(resultTimeoutId);
    clearTimeout(pressTimerId);
    resultModal.hidden = true;
    canvas.classList.remove('is-over');

    timerEl.textContent = '0';
    updateMineCount();

    for (var i = 0; i < rows * cols; i++) {
      cells.push({ mine: false, open: false, flag: false, count: 0 });
    }

    buildBoard();
    fitCanvas();
  }

  /* ---------- 建立 3D 棋盤 ---------- */
  function buildBoard() {
    // 清掉上一局的棋盤
    if (boardGroup) {
      scene.remove(boardGroup);
      tiles.forEach(function (tile) { tile.material.dispose(); });
    }
    boardGroup = new THREE.Group();
    tiles = [];
    flagObjs = [];
    mineObjs = [];
    boomObj = null;

    for (var i = 0; i < rows * cols; i++) {
      var r = Math.floor(i / cols);
      var c = i % cols;
      var material = new THREE.MeshStandardMaterial({
        color: 0x2a1a6e,
        emissive: 0x120a3a,
        roughness: 0.45,
        metalness: 0.2
      });
      var tile = new THREE.Mesh(tileGeo, material);
      tile.position.set(c - (cols - 1) / 2, 0, r - (rows - 1) / 2);
      tile.userData.index = i;
      tile.userData.targetScale = 1;

      var edges = new THREE.LineSegments(edgeGeo, edgeMatClosed);
      tile.add(edges);
      tile.userData.edges = edges;

      tiles.push(tile);
      flagObjs.push(null);
      boardGroup.add(tile);
    }

    // 地板格線，增加賽博龐克的感覺
    var size = Math.max(rows, cols);
    var grid = new THREE.GridHelper(size * 3, size * 3, 0xff2bd6, 0x2c1f63);
    grid.position.y = -0.02;
    boardGroup.add(grid);

    scene.add(boardGroup);

    // 攝影機從斜上方往下看，距離依棋盤大小調整
    camera.position.set(0, size * 1.6, size * 0.42);
    camera.lookAt(0, 0, 0);
  }

  /* ---------- 依螢幕寬度決定畫布大小 ---------- */
  function fitCanvas() {
    var available = Math.min(window.innerWidth, 720) - 46;
    var size = Math.max(available, cols * MIN_CELL_PX); // 太小就維持最小尺寸，改用左右滑動
    size = Math.min(size, 640);
    size = Math.max(size, cols * MIN_CELL_PX);
    renderer.setSize(size, size);
    camera.aspect = 1;
    camera.updateProjectionMatrix();
  }

  /* ---------- 取得數字貼圖（用小畫布寫字，再貼到 3D 平面上） ---------- */
  function getNumberMaterial(count) {
    if (numberMats[count]) return numberMats[count];
    var c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    var ctx = c.getContext('2d');
    ctx.font = 'bold 100px Consolas, "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = NUMBER_COLORS[count];
    ctx.shadowBlur = 18;
    ctx.fillStyle = NUMBER_COLORS[count];
    ctx.fillText(String(count), 64, 70);
    var texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    numberMats[count] = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    return numberMats[count];
  }

  /* ---------- 取得某格周圍的格子編號 ---------- */
  function neighbors(index) {
    var r = Math.floor(index / cols);
    var c = index % cols;
    var list = [];
    for (var dr = -1; dr <= 1; dr++) {
      for (var dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        var nr = r + dr;
        var nc = c + dc;
        if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
          list.push(nr * cols + nc);
        }
      }
    }
    return list;
  }

  /* ---------- 埋地雷（第一下點擊後才埋，保證第一下安全） ---------- */
  function placeMines(safeIndex) {
    // 第一下點的格子和它周圍一圈都不放雷
    var blocked = {};
    blocked[safeIndex] = true;
    neighbors(safeIndex).forEach(function (n) { blocked[n] = true; });

    var candidates = [];
    for (var i = 0; i < cells.length; i++) {
      if (!blocked[i]) candidates.push(i);
    }

    // 洗牌後取前面幾格放雷
    for (var j = candidates.length - 1; j > 0; j--) {
      var k = Math.floor(Math.random() * (j + 1));
      var temp = candidates[j];
      candidates[j] = candidates[k];
      candidates[k] = temp;
    }
    for (var m = 0; m < mineTotal; m++) {
      cells[candidates[m]].mine = true;
    }

    // 計算每格周圍的地雷數
    for (var x = 0; x < cells.length; x++) {
      if (cells[x].mine) continue;
      var count = 0;
      neighbors(x).forEach(function (n) {
        if (cells[n].mine) count++;
      });
      cells[x].count = count;
    }
    minesPlaced = true;
  }

  /* ---------- 翻開格子 ---------- */
  function openCell(index) {
    if (gameOver) return;
    var cell = cells[index];
    if (cell.open || cell.flag) return;

    if (!minesPlaced) {
      placeMines(index);
      startTimer();
    }

    if (cell.mine) {
      lose(index);
      return;
    }

    // 空白格會連帶展開周圍一片
    var queue = [index];
    while (queue.length > 0) {
      var current = queue.pop();
      var c = cells[current];
      if (c.open || c.flag || c.mine) continue;
      c.open = true;
      openedCount++;
      drawOpenCell(current);
      if (c.count === 0) {
        neighbors(current).forEach(function (n) {
          if (!cells[n].open && !cells[n].flag) queue.push(n);
        });
      }
    }

    if (openedCount === rows * cols - mineTotal) {
      win();
    }
  }

  // 把方塊壓扁變暗，表示已翻開
  function sinkTile(index) {
    var tile = tiles[index];
    tile.userData.targetScale = OPEN_SCALE;
    tile.material.color.setHex(0x0d081f);
    tile.material.emissive.setHex(0x000000);
    tile.userData.edges.material = edgeMatOpen;
  }

  function drawOpenCell(index) {
    sinkTile(index);
    var count = cells[index].count;
    if (count > 0) {
      var tile = tiles[index];
      var label = new THREE.Mesh(numberGeo, getNumberMaterial(count));
      label.position.set(tile.position.x, TILE_HEIGHT * OPEN_SCALE + 0.02, tile.position.z);
      boardGroup.add(label);
    }
  }

  /* ---------- 插旗／取消插旗 ---------- */
  function addFlag(index) {
    var tile = tiles[index];
    var flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.set(tile.position.x, TILE_HEIGHT + 0.25, tile.position.z);
    flag.rotation.y = Math.PI / 4;
    boardGroup.add(flag);
    flagObjs[index] = flag;
  }

  function toggleFlag(index) {
    if (gameOver) return;
    var cell = cells[index];
    if (cell.open) return;

    // 防止同一格在極短時間內被重複切換（例如長按同時觸發右鍵選單）
    var now = Date.now();
    if (index === lastFlagIndex && now - lastFlagTime < 400) return;
    lastFlagIndex = index;
    lastFlagTime = now;

    cell.flag = !cell.flag;
    flagCount += cell.flag ? 1 : -1;
    if (cell.flag) {
      addFlag(index);
    } else if (flagObjs[index]) {
      boardGroup.remove(flagObjs[index]);
      flagObjs[index] = null;
    }
    updateMineCount();
  }

  function updateMineCount() {
    mineCountEl.textContent = String(mineTotal - flagCount);
  }

  /* ---------- 計時器 ---------- */
  function startTimer() {
    stopTimer();
    timerId = setInterval(function () {
      if (seconds < 999) seconds++;
      timerEl.textContent = String(seconds);
    }, 1000);
  }

  function stopTimer() {
    clearInterval(timerId);
    timerId = null;
  }

  /* ---------- 勝負處理 ---------- */
  function endGame() {
    gameOver = true;
    stopTimer();
    setHover(-1);
    canvas.classList.add('is-over');
  }

  function lose(boomIndex) {
    endGame();

    // 顯示所有地雷，並標出插錯的旗
    for (var i = 0; i < cells.length; i++) {
      var cell = cells[i];
      if (cell.mine && !cell.flag) {
        sinkTile(i);
        var isBoom = i === boomIndex;
        var mine = new THREE.Mesh(mineGeo, isBoom ? boomMat : mineMat);
        mine.position.set(tiles[i].position.x, TILE_HEIGHT * OPEN_SCALE + 0.32, tiles[i].position.z);
        boardGroup.add(mine);
        mineObjs.push(mine);
        if (isBoom) {
          boomObj = mine;
          tiles[i].material.color.setHex(0xff3860);
          tiles[i].material.emissive.setHex(0x8a0f2a);
        }
      } else if (!cell.mine && cell.flag && flagObjs[i]) {
        flagObjs[i].material = wrongFlagMat; // 插錯的旗變暗紅色
      }
    }

    resultTimeoutId = setTimeout(function () {
      showResult(false);
    }, RESULT_DELAY_MS);
  }

  function win() {
    endGame();

    // 自動幫剩下的地雷插上旗
    for (var i = 0; i < cells.length; i++) {
      if (cells[i].mine && !cells[i].flag) {
        cells[i].flag = true;
        flagCount++;
        addFlag(i);
      }
    }
    updateMineCount();

    resultTimeoutId = setTimeout(function () {
      showResult(true);
    }, RESULT_DELAY_MS);
  }

  function showResult(isWin) {
    resultBox.classList.toggle('is-win', isWin);
    if (isWin) {
      resultTitle.textContent = '任務完成！';
      resultText.textContent = '你成功避開所有地雷，花了 ' + seconds + ' 秒。';
    } else {
      resultTitle.textContent = '轟！踩到地雷了';
      resultText.textContent = '這次撐了 ' + seconds + ' 秒，再挑戰一次吧。';
    }
    resultModal.hidden = false;
    playAgainBtn.focus();
  }

  /* ---------- 插旗模式切換 ---------- */
  function setFlagMode(on) {
    flagMode = on;
    flagModeBtn.classList.toggle('is-flag-on', on);
    flagModeBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    flagModeBtn.textContent = '插旗模式：' + (on ? '開' : '關');
  }

  /* ---------- 從滑鼠／手指位置找出點到哪一格 ---------- */
  function pickIndex(event) {
    var rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return -1;
    pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    var hits = raycaster.intersectObjects(tiles, false);
    return hits.length > 0 ? hits[0].object.userData.index : -1;
  }

  /* ---------- 滑鼠移到格子上的發光效果 ---------- */
  function setHover(index) {
    if (index === hoverIndex) return;
    if (hoverIndex >= 0 && cells[hoverIndex] && !cells[hoverIndex].open && !gameOver) {
      tiles[hoverIndex].material.emissive.setHex(0x120a3a);
    }
    hoverIndex = index;
    if (index >= 0 && !cells[index].open) {
      tiles[index].material.emissive.setHex(0x0a6078);
    }
  }

  /* ---------- 棋盤操作事件 ---------- */
  // 左鍵／點一下：翻開（插旗模式開啟時改為插旗）
  canvas.addEventListener('click', function (event) {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    var index = pickIndex(event);
    if (index < 0) return;
    if (flagMode) {
      toggleFlag(index);
    } else {
      openCell(index);
    }
  });

  // 右鍵：插旗
  canvas.addEventListener('contextmenu', function (event) {
    event.preventDefault();
    var index = pickIndex(event);
    if (index < 0) return;
    toggleFlag(index);
  });

  // 手機長按：插旗
  canvas.addEventListener('pointerdown', function (event) {
    suppressClick = false;
    if (event.pointerType === 'mouse') return;
    var index = pickIndex(event);
    if (index < 0) return;
    pressStartX = event.clientX;
    pressStartY = event.clientY;
    clearTimeout(pressTimerId);
    pressTimerId = setTimeout(function () {
      suppressClick = true; // 長按後放開手指不要再觸發翻開
      toggleFlag(index);
    }, LONG_PRESS_MS);
  });

  canvas.addEventListener('pointermove', function (event) {
    if (event.pointerType === 'mouse') {
      // 滑鼠：顯示滑過的發光效果
      if (!gameOver) setHover(pickIndex(event));
      return;
    }
    // 手指移動（在滑動棋盤）時取消長按
    if (Math.abs(event.clientX - pressStartX) > 10 || Math.abs(event.clientY - pressStartY) > 10) {
      clearTimeout(pressTimerId);
    }
  });

  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (name) {
    canvas.addEventListener(name, function () {
      clearTimeout(pressTimerId);
      if (name === 'pointerleave') setHover(-1);
    });
  });

  /* ---------- 按鈕事件 ---------- */
  restartBtn.addEventListener('click', newGame);

  flagModeBtn.addEventListener('click', function () {
    setFlagMode(!flagMode);
  });

  levelBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      levelKey = btn.dataset.level;
      levelBtns.forEach(function (b) {
        b.classList.toggle('is-active', b === btn);
      });
      newGame();
    });
  });

  rulesBtn.addEventListener('click', function () {
    rulesModal.hidden = false;
    rulesCloseBtn.focus();
  });
  rulesCloseBtn.addEventListener('click', function () {
    rulesModal.hidden = true;
  });

  playAgainBtn.addEventListener('click', newGame);
  resultCloseBtn.addEventListener('click', function () {
    resultModal.hidden = true;
  });

  // 點彈窗外的暗色區域也能關閉
  [rulesModal, resultModal].forEach(function (modal) {
    modal.addEventListener('click', function (event) {
      if (event.target === modal) modal.hidden = true;
    });
  });

  // 按 Esc 關閉彈窗
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      rulesModal.hidden = true;
      resultModal.hidden = true;
    }
  });

  // 視窗大小改變時重新調整畫布大小
  window.addEventListener('resize', fitCanvas);

  /* ---------- 動畫迴圈：每一格畫面都重畫一次 ---------- */
  function animate(time) {
    requestAnimationFrame(animate);
    var t = (time || 0) / 1000;

    // 方塊翻開時慢慢壓扁
    for (var i = 0; i < tiles.length; i++) {
      var tile = tiles[i];
      var target = tile.userData.targetScale;
      if (Math.abs(tile.scale.y - target) > 0.001) {
        tile.scale.y += (target - tile.scale.y) * 0.25;
      }
    }

    // 地雷慢慢旋轉，踩到的那顆會脹縮
    for (var j = 0; j < mineObjs.length; j++) {
      mineObjs[j].rotation.y = t * 1.5;
      mineObjs[j].rotation.x = t;
    }
    if (boomObj) {
      var pulse = 1.25 + Math.sin(t * 9) * 0.25;
      boomObj.scale.set(pulse, pulse, pulse);
    }

    renderer.render(scene, camera);
  }

  /* ---------- 啟動遊戲 ---------- */
  newGame();
  requestAnimationFrame(animate);
})();
