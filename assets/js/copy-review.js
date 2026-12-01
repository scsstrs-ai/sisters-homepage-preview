(function () {
  if (window.__SISTERS_COPY_REVIEW_INIT__) return;
  window.__SISTERS_COPY_REVIEW_INIT__ = true;

  const variantId = document.body.dataset.variant || 'v1';
  const variantTitle = document.body.dataset.variantTitle || variantId;
  const LOCAL_BLOCKS_KEY = 'sisters_cr_blocks_v1';
  const LOCAL_EVENTS_KEY = 'sisters_cr_events_v1';
  const LOCAL_VOTES_KEY = 'sisters_cr_votes_v1';
  const NAME_KEY = 'sisters_reviewer_name';
  const UID_KEY = 'sisters_local_uid';

  function getLocalUid() {
    let uid = localStorage.getItem(UID_KEY);
    if (!uid) {
      uid = 'local_' + Math.random().toString(36).slice(2, 11);
      localStorage.setItem(UID_KEY, uid);
    }
    return uid;
  }

  function getAuthorName() {
    return (localStorage.getItem(NAME_KEY) || '').trim();
  }

  function setAuthorName(name) {
    const clean = (name || '').trim().slice(0, 60);
    if (clean) localStorage.setItem(NAME_KEY, clean);
    return clean;
  }

  function slugify(str) {
    const map = {
      а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',
      л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'ts',
      ч:'ch',ш:'sh',щ:'sch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya'
    };
    return (str || 'sec')
      .toLowerCase()
      .split('')
      .map((ch) => (map[ch] !== undefined ? map[ch] : ch))
      .join('')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'sec';
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatTs(ts) {
    if (!ts) return 'только что';
    let d;
    if (typeof ts.toDate === 'function') d = ts.toDate();
    else if (typeof ts === 'number') d = new Date(ts);
    else if (typeof ts === 'string') d = new Date(ts);
    else return 'только что';
    if (isNaN(d.getTime())) return 'только что';
    return d.toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  // ------------------------------------------------------------------------
  // 1. Index Editable Leaf Copy Blocks
  // ------------------------------------------------------------------------
  const SELECTORS = [
    '.concept-prologue h2',
    '.concept-prologue .cp-hook',
    '.concept-prologue h3',
    '.concept-prologue p',
    'main h1',
    'main h2',
    'main h3',
    'main h4',
    'main p',
    'main li',
    'main .idea-hook',
    'main .idea-meta',
    'main .eyebrow',
    'main .ed-kicker',
    'main .medallion-kicker',
    'main .m-title',
    'main .m-brief',
    'main .proof-cell strong',
    'main .proof-cell span',
    'main .eco-card strong',
    'main .eco-card span',
    'main .ed-case-top span',
    'main .ed-case-team',
    'main .award-pill strong',
    'main .award-pill span',
    'main .award-item strong',
    'main .award-item span',
    'main .cm-cell span',
    'main .client-meta',
    'main .t5-step strong',
    'main .t5-step span',
    'main .hand-note',
    'main .seal-text',
    'main .case-metric',
    'footer p'
  ].join(', ');

  const BLOCK_TAGS = new Set(['DIV', 'P', 'UL', 'OL', 'SECTION', 'ARTICLE', 'H1', 'H2', 'H3', 'H4', 'TABLE']);
  const registry = new Map(); // blockId -> { el, blockId, variant, sectionTitle, originalText, originalHtml }
  const orderedIds = [];

  function findSectionMeta(el) {
    const sec = el.closest('section, footer, header');
    if (!sec) return { id: 'page', title: 'Страница' };
    if (sec.dataset.sectionTitle) return { id: sec.id || 'prologue', title: sec.dataset.sectionTitle };
    if (sec.tagName === 'FOOTER') return { id: 'footer', title: 'Подвал сайта' };
    const h = sec.querySelector('h1, h2');
    const title = h ? h.innerText.trim().slice(0, 64) : (sec.id || 'Секция');
    return { id: sec.id || slugify(title), title };
  }

  function hasNestedBlock(el) {
    return Array.from(el.children).some((child) => BLOCK_TAGS.has(child.tagName));
  }

  let counter = 0;
  document.querySelectorAll(SELECTORS).forEach((el) => {
    if (el.closest('form, .modal-backdrop, .modal-bg, .cr-ignore, .showcase-caption')) return;
    if (el.matches('a, button')) return;
    const btnParent = el.closest('button, a');
    if (btnParent && !el.matches('.m-title, .m-brief')) return;
    if (hasNestedBlock(el)) return;

    const rawText = (el.innerText || '').trim();
    if (!rawText || rawText.length < 2) return;

    counter += 1;
    const sec = findSectionMeta(el);
    const secSlug = slugify(sec.id || sec.title);
    const tag = el.tagName.toLowerCase();
    const copyId = `${variantId}__${secSlug}_${tag}_${counter}`.slice(0, 96);

    el.dataset.copyId = copyId;
    registry.set(copyId, {
      el,
      blockId: copyId,
      variant: variantId,
      sectionTitle: sec.title,
      originalText: rawText,
      originalHtml: el.innerHTML
    });
    orderedIds.push(copyId);
  });

  // ------------------------------------------------------------------------
  // 2. State Store (Firestore + LocalStorage Mirror)
  // ------------------------------------------------------------------------
  let editMode = true;
  let syncMode = 'local'; // 'cloud' | 'local' | 'connecting' | 'error'
  let authUid = getLocalUid();
  let allBlocks = {}; // blockId -> blockDoc
  let allEvents = []; // array of eventDocs
  let allVotes = {}; // voteId (variant__uid) -> voteDoc
  let pendingVoteScore = null;
  let voteStatusMsg = '';
  let firebaseApi = null;
  let activeBlockId = null;
  let drawerFilter = 'all';

  function loadLocalCache() {
    try {
      const b = JSON.parse(localStorage.getItem(LOCAL_BLOCKS_KEY) || '{}');
      if (b && typeof b === 'object') allBlocks = b;
    } catch (_) {}
    try {
      const ev = JSON.parse(localStorage.getItem(LOCAL_EVENTS_KEY) || '[]');
      if (Array.isArray(ev)) allEvents = ev;
    } catch (_) {}
    try {
      const vt = JSON.parse(localStorage.getItem(LOCAL_VOTES_KEY) || '{}');
      if (vt && typeof vt === 'object') allVotes = vt;
    } catch (_) {}
  }

  function saveLocalCache() {
    try {
      localStorage.setItem(LOCAL_BLOCKS_KEY, JSON.stringify(allBlocks));
      localStorage.setItem(LOCAL_EVENTS_KEY, JSON.stringify(allEvents));
      localStorage.setItem(LOCAL_VOTES_KEY, JSON.stringify(allVotes));
    } catch (_) {}
  }

  loadLocalCache();

  // ------------------------------------------------------------------------
  // 3. Apply State to DOM & Parent Bridge
  // ------------------------------------------------------------------------
  const ALL_VARIANTS = ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'v8', 'v9', 'v10', 'v11', 'ideas'];
  const VOTE_VARIANTS = ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'v8', 'v9', 'v10', 'v11'];
  const VOTE_LABELS = {
    1: 'Не заходит',
    2: 'Слабовато',
    3: 'Нормально',
    4: 'Хорошо',
    5: 'В точку!'
  };

  function computeVoteStatsByVariant() {
    const out = {};
    VOTE_VARIANTS.forEach((v) => {
      out[v] = { count: 0, avg: 0, votes: [] };
    });
    Object.entries(allVotes).forEach(([voteId, vote]) => {
      if (!vote || !out[vote.variant]) return;
      const sc = Number(vote.score);
      if (!(sc >= 1 && sc <= 5)) return;
      out[vote.variant].votes.push({ voteId, ...vote, score: sc });
    });
    VOTE_VARIANTS.forEach((v) => {
      const list = out[v].votes;
      out[v].count = list.length;
      if (list.length > 0) {
        const sum = list.reduce((s, item) => s + item.score, 0);
        out[v].avg = Math.round((sum / list.length) * 10) / 10;
      }
      list.sort((a, b) => (b.score !== a.score ? b.score - a.score : String(a.voterName || '').localeCompare(String(b.voterName || ''))));
    });
    return out;
  }

  function computeStatsByVariant() {
    const out = {};
    ALL_VARIANTS.forEach((v) => {
      out[v] = { edits: 0, openComments: 0, resolvedComments: 0, total: 0 };
    });
    Object.values(allBlocks).forEach((b) => {
      if (b && b.isEdited && out[b.variant]) out[b.variant].edits += 1;
    });
    allEvents.forEach((ev) => {
      if (!ev || ev.type !== 'comment' || !out[ev.variant]) return;
      if (ev.resolved) out[ev.variant].resolvedComments += 1;
      else out[ev.variant].openComments += 1;
    });
    ALL_VARIANTS.forEach((v) => {
      out[v].total = out[v].edits + out[v].openComments;
    });
    return out;
  }

  function applyDomState() {
    document.body.classList.toggle('cr-mode-edit', editMode);

    orderedIds.forEach((id) => {
      const meta = registry.get(id);
      const docData = allBlocks[id];
      const comments = allEvents.filter((e) => e.blockId === id && e.type === 'comment');
      const openCount = comments.filter((c) => !c.resolved).length;
      const resolvedCount = comments.filter((c) => c.resolved).length;
      const isEdited = Boolean(docData && docData.isEdited && docData.currentText !== meta.originalText);

      // Remove existing pill holder before restoring/updating text
      const oldPills = meta.el.querySelector('.cr-pills');
      if (oldPills) oldPills.remove();

      if (isEdited) {
        meta.el.textContent = docData.currentText;
        meta.el.classList.add('cr-has-edit');
      } else {
        meta.el.innerHTML = meta.originalHtml;
        meta.el.classList.remove('cr-has-edit');
      }

      if (isEdited || comments.length > 0) {
        const pillWrap = document.createElement('span');
        pillWrap.className = 'cr-pills cr-ignore';
        pillWrap.setAttribute('contenteditable', 'false');
        if (isEdited) {
          const ep = document.createElement('span');
          ep.className = 'cr-pill cr-pill-edit';
          ep.textContent = '✏️ Правлено';
          pillWrap.appendChild(ep);
        }
        if (openCount > 0) {
          const cp = document.createElement('span');
          cp.className = 'cr-pill cr-pill-open';
          cp.textContent = '💬 ' + openCount;
          pillWrap.appendChild(cp);
        } else if (resolvedCount > 0) {
          const rp = document.createElement('span');
          rp.className = 'cr-pill cr-pill-resolved';
          rp.textContent = '✓ ' + resolvedCount;
          pillWrap.appendChild(rp);
        }
        meta.el.appendChild(pillWrap);
      }
    });

    renderVoteWidget();
    updateFloatingBar();
    renderDrawerList();
    if (activeBlockId) renderEditorModalContent();
    notifyParent();
  }

  function notifyParent() {
    if (window.parent === window) return;
    const allStatsByVariant = computeStatsByVariant();
    const allVoteStats = computeVoteStatsByVariant();
    window.parent.postMessage(
      {
        type: 'cr:state',
        variant: variantId,
        variantTitle,
        stats: allStatsByVariant[variantId],
        allStatsByVariant,
        allVoteStats,
        allVotes,
        allBlocks,
        allEvents,
        syncMode,
        editMode,
        authorName: getAuthorName()
      },
      '*'
    );
  }

  async function castVote(score) {
    if (!VOTE_VARIANTS.includes(variantId)) return;
    const sc = Number(score);
    if (!(sc >= 1 && sc <= 5)) return;

    const mount = document.querySelector('[data-vote-mount]');
    const inlineInput = mount ? mount.querySelector('.cp-vote-name-input') : null;
    let name = getAuthorName();
    if (!name && inlineInput && inlineInput.value.trim()) {
      name = setAuthorName(inlineInput.value);
    }
    if (!name) {
      pendingVoteScore = sc;
      voteStatusMsg = 'Введите ваше имя ниже (или в кнопке «Имя» сверху), и оценка сохранится.';
      renderVoteWidget();
      const inp = document.querySelector('.cp-vote-name-input');
      if (inp) inp.focus();
      return;
    }

    pendingVoteScore = null;
    voteStatusMsg = '';
    const voteId = variantId + '__' + authUid;
    allVotes[voteId] = {
      variant: variantId,
      score: sc,
      voterName: name,
      voterUid: authUid,
      updatedAt: Date.now()
    };
    saveLocalCache();
    renderVoteWidget();
    notifyParent();

    if (firebaseApi && syncMode === 'cloud') {
      try {
        const { db, doc, setDoc, serverTimestamp } = firebaseApi;
        await setDoc(doc(db, 'copy_votes', voteId), {
          variant: variantId,
          score: sc,
          voterName: name,
          voterUid: authUid,
          updatedAt: serverTimestamp()
        });
      } catch (err) {
        console.warn('Firestore vote save failed:', err);
      }
    }
  }

  async function clearMyVote() {
    if (!VOTE_VARIANTS.includes(variantId)) return;
    const voteId = variantId + '__' + authUid;
    if (!allVotes[voteId]) return;
    delete allVotes[voteId];
    pendingVoteScore = null;
    voteStatusMsg = '';
    saveLocalCache();
    renderVoteWidget();
    notifyParent();

    if (firebaseApi && syncMode === 'cloud') {
      try {
        const { db, doc, deleteDoc } = firebaseApi;
        await deleteDoc(doc(db, 'copy_votes', voteId));
      } catch (err) {
        console.warn('Firestore vote delete failed:', err);
      }
    }
  }

  function renderVoteWidget() {
    const mount = document.querySelector('[data-vote-mount]');
    if (!mount || !VOTE_VARIANTS.includes(variantId)) return;

    const allStats = computeVoteStatsByVariant();
    const stat = allStats[variantId] || { count: 0, avg: 0, votes: [] };
    const myVoteId = variantId + '__' + authUid;
    const myVote = allVotes[myVoteId];
    const myScore = myVote ? Number(myVote.score) : 0;
    const authorName = getAuthorName();

    const summaryHtml =
      stat.count > 0
        ? `★ ${stat.avg.toFixed(1)} · ${stat.count} ${stat.count === 1 ? 'голос' : stat.count < 5 ? 'голоса' : 'голосов'}`
        : 'Пока нет оценок';

    const scaleHtml = [1, 2, 3, 4, 5]
      .map((n) => {
        const active = myScore === n ? ' active' : '';
        return `<button type="button" class="cp-vote-btn${active}" data-vote-score="${n}" aria-pressed="${myScore === n ? 'true' : 'false'}">
          <span class="cp-vote-num">${n}</span>
          <span class="cp-vote-lbl">${escapeHtml(VOTE_LABELS[n])}</span>
        </button>`;
      })
      .join('');

    const votersHtml = stat.votes
      .map((v) => {
        const mineClass = v.voterUid === authUid ? ' mine' : '';
        return `<span class="cp-voter-chip${mineClass}">${escapeHtml(v.voterName || 'коллега')}: ${v.score}/5</span>`;
      })
      .join('');

    const nameRowHtml = authorName
      ? `<span>Вы голосуете как <strong>${escapeHtml(authorName)}</strong></span>`
      : `<label for="cpVoteNameInput">Ваше имя для голоса:</label>
         <input id="cpVoteNameInput" class="cp-vote-name-input" type="text" maxlength="60" placeholder="Например: Аня" value="" />
         <button type="button" class="cp-vote-clear" id="cpVoteNameSaveBtn">Ок</button>`;

    mount.innerHTML = `
      <div class="cp-vote-card cr-ignore">
        <div class="cp-vote-head">
          <div class="cp-vote-title">Насколько вам нравится этот вариант?</div>
          <div class="cp-vote-summary">${summaryHtml}</div>
        </div>
        <div class="cp-vote-scale" role="group" aria-label="Оценка варианта от 1 до 5">
          ${scaleHtml}
        </div>
        <div class="cp-vote-foot">
          <div class="cp-vote-author-row">
            ${nameRowHtml}
            ${myVote ? '<button type="button" class="cp-vote-clear" id="cpVoteClearBtn">Сбросить мою оценку</button>' : ''}
          </div>
          ${votersHtml ? `<div class="cp-voters-list">${votersHtml}</div>` : ''}
        </div>
        ${voteStatusMsg ? `<div class="cp-vote-status" style="margin-top:8px;color:#801E16;font-weight:600;">${escapeHtml(voteStatusMsg)}</div>` : ''}
      </div>
    `;

    mount.querySelectorAll('[data-vote-score]').forEach((btn) => {
      btn.addEventListener('click', () => castVote(btn.dataset.voteScore));
    });

    const clearBtn = mount.querySelector('#cpVoteClearBtn');
    if (clearBtn) clearBtn.addEventListener('click', clearMyVote);

    const nameInput = mount.querySelector('#cpVoteNameInput');
    const nameSaveBtn = mount.querySelector('#cpVoteNameSaveBtn');
    const submitName = () => {
      if (!nameInput) return;
      const clean = setAuthorName(nameInput.value);
      if (!clean) return;
      if (pendingVoteScore) {
        const sc = pendingVoteScore;
        pendingVoteScore = null;
        castVote(sc);
      } else {
        voteStatusMsg = '';
        renderVoteWidget();
        notifyParent();
      }
    };
    if (nameSaveBtn) nameSaveBtn.addEventListener('click', submitName);
    if (nameInput) {
      nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submitName();
        }
      });
    }
  }

  // ------------------------------------------------------------------------
  // 4. Write Actions (Edit, Revert, Restore History, Comment, Resolve, Delete)
  // ------------------------------------------------------------------------
  async function saveBlockEdit(blockId, newText, authorName) {
    const meta = registry.get(blockId);
    if (!meta) return;
    const cleanText = newText.trim();
    if (!cleanText) return;
    const prevBlock = allBlocks[blockId];
    const previousText = prevBlock && prevBlock.isEdited ? prevBlock.currentText : meta.originalText;
    const isEdited = cleanText !== meta.originalText;
    const now = Date.now();

    const blockDoc = {
      variant: variantId,
      blockId,
      sectionTitle: meta.sectionTitle,
      originalText: meta.originalText,
      currentText: cleanText,
      isEdited,
      updatedByName: authorName,
      updatedByUid: authUid,
      updatedAt: now
    };
    const eventDoc = {
      id: 'ev_' + now + '_' + Math.random().toString(36).slice(2, 7),
      variant: variantId,
      blockId,
      sectionTitle: meta.sectionTitle,
      type: 'edit',
      text: cleanText,
      previousText,
      originalText: meta.originalText,
      resolved: false,
      authorName,
      authorUid: authUid,
      createdAt: now
    };

    allBlocks[blockId] = blockDoc;
    allEvents = [eventDoc, ...allEvents];
    saveLocalCache();
    applyDomState();

    if (firebaseApi && syncMode === 'cloud') {
      try {
        const { db, doc, setDoc, addDoc, collection, serverTimestamp } = firebaseApi;
        await setDoc(doc(db, 'copy_blocks', blockId), {
          ...blockDoc,
          updatedAt: serverTimestamp()
        });
        await addDoc(collection(db, 'copy_events'), {
          variant: eventDoc.variant,
          blockId: eventDoc.blockId,
          sectionTitle: eventDoc.sectionTitle,
          type: 'edit',
          text: eventDoc.text,
          previousText: eventDoc.previousText,
          originalText: eventDoc.originalText,
          resolved: false,
          authorName: eventDoc.authorName,
          authorUid: authUid,
          createdAt: serverTimestamp()
        });
      } catch (err) {
        console.warn('Firestore saveBlockEdit failed:', err);
      }
    }
  }

  async function revertBlockEdit(blockId, authorName) {
    const meta = registry.get(blockId);
    if (!meta) return;
    await saveBlockEdit(blockId, meta.originalText, authorName);
  }

  async function addComment(blockId, text, authorName) {
    const meta = registry.get(blockId);
    if (!meta) return;
    const clean = text.trim();
    if (!clean) return;
    const now = Date.now();
    const eventDoc = {
      id: 'ev_' + now + '_' + Math.random().toString(36).slice(2, 7),
      variant: variantId,
      blockId,
      sectionTitle: meta.sectionTitle,
      type: 'comment',
      text: clean,
      previousText: '',
      originalText: meta.originalText,
      resolved: false,
      authorName,
      authorUid: authUid,
      createdAt: now
    };

    allEvents = [eventDoc, ...allEvents];
    saveLocalCache();
    applyDomState();

    if (firebaseApi && syncMode === 'cloud') {
      try {
        const { db, addDoc, collection, serverTimestamp } = firebaseApi;
        await addDoc(collection(db, 'copy_events'), {
          variant: eventDoc.variant,
          blockId: eventDoc.blockId,
          sectionTitle: eventDoc.sectionTitle,
          type: 'comment',
          text: eventDoc.text,
          previousText: '',
          originalText: eventDoc.originalText,
          resolved: false,
          authorName: eventDoc.authorName,
          authorUid: authUid,
          createdAt: serverTimestamp()
        });
      } catch (err) {
        console.warn('Firestore addComment failed:', err);
      }
    }
  }

  async function toggleResolveComment(eventId) {
    const target = allEvents.find((e) => e.id === eventId);
    if (!target) return;
    const nextVal = !target.resolved;
    target.resolved = nextVal;
    saveLocalCache();
    applyDomState();

    if (firebaseApi && syncMode === 'cloud' && !String(eventId).startsWith('ev_')) {
      try {
        const { db, doc, updateDoc } = firebaseApi;
        await updateDoc(doc(db, 'copy_events', eventId), { resolved: nextVal });
      } catch (err) {
        console.warn('Firestore toggleResolve failed:', err);
      }
    }
  }

  async function deleteComment(eventId) {
    const target = allEvents.find((e) => e.id === eventId);
    if (!target || target.authorUid !== authUid) return;
    allEvents = allEvents.filter((e) => e.id !== eventId);
    saveLocalCache();
    applyDomState();

    if (firebaseApi && syncMode === 'cloud' && !String(eventId).startsWith('ev_')) {
      try {
        const { db, doc, deleteDoc } = firebaseApi;
        await deleteDoc(doc(db, 'copy_events', eventId));
      } catch (err) {
        console.warn('Firestore deleteComment failed:', err);
      }
    }
  }

  // ------------------------------------------------------------------------
  // 5. Markdown Summary Generator
  // ------------------------------------------------------------------------
  function buildMarkdownSummary() {
    const names = {
      v1: 'Вариант 1 · Бережная пересборка',
      v2: 'Вариант 2 · Авторский крафт',
      v3: 'Вариант 3 · Редакционный флагман',
      v4: 'Вариант 4 · Без долгих брифов',
      v5: 'Вариант 5 · Честный разговор',
      v6: 'Вариант 6 · В четыре руки',
      v7: 'Вариант 7 · Деловая забота',
      v8: 'Вариант 8 · Почерк',
      v9: 'Вариант 9 · Вам идёт',
      v10: 'Вариант 10 · Родные бренды',
      v11: 'Вариант 11 · Ручная работа тиражом',
      ideas: '5 больших идей · Банк формулировок'
    };
    const voteStats = computeVoteStatsByVariant();
    const lines = ['# Сводка правок, оценок и комментариев к текстам сайта «Сёстры»', ''];

    const votedList = VOTE_VARIANTS.filter((v) => voteStats[v] && voteStats[v].count > 0);
    if (votedList.length > 0) {
      lines.push('## Рейтинг вариантов (голосование команды)', '');
      VOTE_VARIANTS.slice()
        .sort((a, b) => voteStats[b].avg - voteStats[a].avg)
        .forEach((v) => {
          const st = voteStats[v];
          if (!st || st.count === 0) return;
          const voters = st.votes.map((x) => `${x.voterName || 'коллега'}: ${x.score}/5`).join(', ');
          lines.push(`- **${names[v]}** — **${st.avg.toFixed(1)} / 5** (голосов: ${st.count}: ${voters})`);
        });
      lines.push('');
    }

    ALL_VARIANTS.forEach((v) => {
      const vBlocks = Object.values(allBlocks).filter((b) => b && b.variant === v && b.isEdited);
      const vComments = allEvents.filter((e) => e && e.variant === v && e.type === 'comment');
      if (vBlocks.length === 0 && vComments.length === 0) return;
      lines.push('## ' + names[v], '');
      if (vBlocks.length > 0) {
        lines.push('### Правки текста (' + vBlocks.length + ')', '');
        vBlocks.forEach((b, i) => {
          lines.push(
            `${i + 1}. **${b.sectionTitle || 'Раздел'}** (автор: ${b.updatedByName || 'коллега'})`,
            `   - Было: ${b.originalText}`,
            `   - Стало: ${b.currentText}`,
            ''
          );
        });
      }
      if (vComments.length > 0) {
        lines.push('### Комментарии (' + vComments.length + ')', '');
        vComments.forEach((c, i) => {
          const st = c.resolved ? '[Решено]' : '[Открыт]';
          lines.push(
            `${i + 1}. ${st} **${c.sectionTitle || 'Раздел'}** — *${c.authorName || 'коллега'}*: ${c.text}`,
            c.originalText ? `   - Фрагмент: «${c.originalText.slice(0, 140)}»` : '',
            ''
          );
        });
      }
    });
    if (lines.length <= 2) {
      lines.push('Пока нет сохранённых оценок, правок или комментариев.');
    }
    return lines.filter((l) => l !== undefined).join('\n');
  }

  function downloadMarkdownSummary() {
    const md = buildMarkdownSummary();
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'sisters-copy-review.md';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ------------------------------------------------------------------------
  // 6. Editor Modal UI & Global Drawer UI
  // ------------------------------------------------------------------------
  const modalBackdrop = document.createElement('div');
  modalBackdrop.className = 'cr-modal-backdrop cr-ignore';
  modalBackdrop.innerHTML = `
    <div class="cr-editor-card" role="dialog" aria-modal="true" aria-labelledby="crModalTitle">
      <div class="cr-modal-head">
        <div>
          <div class="cr-modal-kicker" id="crModalSection">Раздел</div>
          <h3 id="crModalTitle">Правка и комментарий к тексту</h3>
        </div>
        <button type="button" class="cr-close-btn" id="crModalClose" aria-label="Закрыть">✕</button>
      </div>
      <div class="cr-author-bar">
        <span>👤 <strong>Ваше имя для коллег:</strong></span>
        <div class="cr-author-input-row">
          <input type="text" class="cr-name-input" id="crModalNameInput" placeholder="Например: Маргарита или Денис" />
        </div>
      </div>
      <div class="cr-section-box">
        <label class="cr-label" for="crTextEditor">Текст этого блока (можно поправить формулировку)</label>
        <textarea class="cr-textarea" id="crTextEditor"></textarea>
        <div class="cr-btn-row">
          <button type="button" class="cr-btn cr-btn-primary" id="crSaveEditBtn">💾 Сохранить правку текста</button>
          <button type="button" class="cr-btn cr-btn-secondary" id="crRevertBtn" style="display:none;">↺ Вернуть исходный текст</button>
          <span class="cr-status-note" id="crSaveStatus"></span>
        </div>
        <div class="cr-diff-box" id="crDiffBox" style="display:none;"></div>
      </div>
      <div class="cr-section-box" style="margin-bottom:0;">
        <div class="cr-label">Комментарии коллег к этому фрагменту (<span id="crCommentCount">0</span>)</div>
        <div class="cr-comments-list" id="crCommentsList"></div>
        <textarea class="cr-comment-input" id="crCommentInput" placeholder="Напишите комментарий, вопрос или аргумент к этому тексту..."></textarea>
        <div class="cr-btn-row">
          <button type="button" class="cr-btn cr-btn-primary" id="crSendCommentBtn">💬 Отправить комментарий</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(modalBackdrop);

  const drawerBackdrop = document.createElement('div');
  drawerBackdrop.className = 'cr-drawer-backdrop cr-ignore';
  drawerBackdrop.innerHTML = `
    <div class="cr-drawer" role="dialog" aria-modal="true" aria-label="Все правки и комментарии">
      <div class="cr-drawer-head">
        <div>
          <div class="cr-modal-kicker">Совместная работа с текстами</div>
          <h3>Правки и комментарии</h3>
        </div>
        <button type="button" class="cr-close-btn" id="crDrawerClose" aria-label="Закрыть">✕</button>
      </div>
      <div class="cr-drawer-tabs" id="crDrawerTabs">
        <button type="button" class="cr-dtab active" data-filter="all">Все</button>
        <button type="button" class="cr-dtab" data-filter="edits">Правки текста</button>
        <button type="button" class="cr-dtab" data-filter="open">Открытые комменты</button>
        <button type="button" class="cr-dtab" data-filter="resolved">Решённые</button>
      </div>
      <div class="cr-drawer-body" id="crDrawerBody"></div>
      <div class="cr-drawer-foot">
        <button type="button" class="cr-btn cr-btn-secondary" id="crCopyMdBtn">📋 Скопировать сводку</button>
        <button type="button" class="cr-btn cr-btn-primary" id="crDownloadMdBtn">⬇️ Скачать .md</button>
      </div>
    </div>
  `;
  document.body.appendChild(drawerBackdrop);

  let floatingBar = null;
  if (window.self === window.top) {
    floatingBar = document.createElement('div');
    floatingBar.className = 'cr-floating-bar cr-ignore';
    floatingBar.innerHTML = `
      <span id="crSyncDot" style="opacity:0.85;">● Локально</span>
      <button type="button" class="cr-fbtn" id="crFloatName">👤 Имя</button>
      <button type="button" class="cr-fbtn active" id="crFloatMode">✏️ Правки: ВКЛ</button>
      <button type="button" class="cr-fbtn" id="crFloatDrawer">💬 Правки (0)</button>
    `;
    document.body.appendChild(floatingBar);

    floatingBar.querySelector('#crFloatName').addEventListener('click', () => {
      const next = prompt('Как подписывать ваши правки и комментарии?', getAuthorName());
      if (next !== null) {
        setAuthorName(next);
        updateFloatingBar();
        notifyParent();
      }
    });
    floatingBar.querySelector('#crFloatMode').addEventListener('click', () => {
      editMode = !editMode;
      applyDomState();
    });
    floatingBar.querySelector('#crFloatDrawer').addEventListener('click', () => {
      drawerBackdrop.classList.add('open');
      renderDrawerList();
    });
  }

  function updateFloatingBar() {
    if (!floatingBar) return;
    const stats = computeStatsByVariant()[variantId];
    const dot = floatingBar.querySelector('#crSyncDot');
    const nameBtn = floatingBar.querySelector('#crFloatName');
    const modeBtn = floatingBar.querySelector('#crFloatMode');
    const drwBtn = floatingBar.querySelector('#crFloatDrawer');
    dot.textContent = syncMode === 'cloud' ? '● Облако' : '● Локально';
    dot.style.color = syncMode === 'cloud' ? '#86EFAC' : '#FDE68A';
    nameBtn.textContent = '👤 ' + (getAuthorName() || 'Представиться');
    modeBtn.textContent = editMode ? '✏️ Правки: ВКЛ' : '👁 Чтение';
    modeBtn.classList.toggle('active', editMode);
    drwBtn.textContent = `💬 Правки (${stats.total})`;
  }

  function ensureNameOrWarn() {
    const input = modalBackdrop.querySelector('#crModalNameInput');
    const name = setAuthorName(input.value || getAuthorName());
    if (!name) {
      input.focus();
      input.style.borderColor = '#DC2626';
      input.placeholder = 'Введите ваше имя перед сохранением!';
      return null;
    }
    input.style.borderColor = '';
    return name;
  }

  function renderEditorModalContent() {
    if (!activeBlockId) return;
    const meta = registry.get(activeBlockId);
    if (!meta) return;
    const blockDoc = allBlocks[activeBlockId];
    const isEdited = Boolean(blockDoc && blockDoc.isEdited && blockDoc.currentText !== meta.originalText);
    const currentText = isEdited ? blockDoc.currentText : meta.originalText;

    modalBackdrop.querySelector('#crModalSection').textContent = `${variantTitle} · ${meta.sectionTitle}`;
    modalBackdrop.querySelector('#crModalNameInput').value = getAuthorName();

    const textarea = modalBackdrop.querySelector('#crTextEditor');
    if (document.activeElement !== textarea) {
      textarea.value = currentText;
    }

    const revertBtn = modalBackdrop.querySelector('#crRevertBtn');
    revertBtn.style.display = isEdited ? 'inline-flex' : 'none';

    const diffBox = modalBackdrop.querySelector('#crDiffBox');
    const editHistory = allEvents.filter((e) => e.blockId === activeBlockId && e.type === 'edit');
    if (isEdited || editHistory.length > 0) {
      diffBox.style.display = 'grid';
      let html = '';
      if (isEdited) {
        html += `
          <div><strong>Исходный текст:</strong> <span class="cr-diff-old">${escapeHtml(meta.originalText)}</span></div>
          <div class="cr-diff-new"><strong>Правка (${escapeHtml(blockDoc.updatedByName || 'коллега')}):</strong> ${escapeHtml(currentText)}</div>
        `;
      }
      if (editHistory.length > 0) {
        html += `
          <details class="cr-history-details">
            <summary>История версий по этому блоку (${editHistory.length})</summary>
            <div class="cr-history-list">
              ${editHistory
                .slice(0, 10)
                .map(
                  (h, idx) => `
                  <div class="cr-history-item">
                    <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:4px;color:#5C534C;">
                      <span><strong>${escapeHtml(h.authorName || 'Коллега')}</strong> · ${formatTs(h.createdAt)}</span>
                      <button type="button" class="cr-btn cr-btn-ghost" data-restore-idx="${idx}">Сделать основным</button>
                    </div>
                    <div>${escapeHtml(h.text)}</div>
                  </div>
                `
                )
                .join('')}
            </div>
          </details>
        `;
      }
      diffBox.innerHTML = html;
      diffBox.querySelectorAll('[data-restore-idx]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const name = ensureNameOrWarn();
          if (!name) return;
          const hItem = editHistory[Number(btn.dataset.restoreIdx)];
          if (hItem) {
            modalBackdrop.querySelector('#crTextEditor').value = hItem.text;
            await saveBlockEdit(activeBlockId, hItem.text, name);
          }
        });
      });
    } else {
      diffBox.style.display = 'none';
      diffBox.innerHTML = '';
    }

    const comments = allEvents.filter((e) => e.blockId === activeBlockId && e.type === 'comment');
    modalBackdrop.querySelector('#crCommentCount').textContent = String(comments.length);
    const listEl = modalBackdrop.querySelector('#crCommentsList');
    if (comments.length === 0) {
      listEl.innerHTML = '<div style="font-size:13px;color:#5C534C;">Пока нет комментариев к этому фрагменту.</div>';
    } else {
      listEl.innerHTML = comments
        .map(
          (c) => `
          <div class="cr-comment-card ${c.resolved ? 'resolved' : ''}">
            <div class="cr-comment-meta">
              <span><strong>${escapeHtml(c.authorName || 'Коллега')}</strong> · ${formatTs(c.createdAt)}</span>
              <span>${c.resolved ? '✓ Решено' : 'Открыт'}</span>
            </div>
            <p class="cr-comment-text">${escapeHtml(c.text)}</p>
            <div class="cr-comment-actions">
              <button type="button" class="cr-btn cr-btn-ghost" data-resolve-id="${escapeHtml(c.id)}">
                ${c.resolved ? 'Открыть снова' : '✓ Решено'}
              </button>
              ${
                c.authorUid === authUid
                  ? `<button type="button" class="cr-btn cr-btn-ghost" data-delete-id="${escapeHtml(c.id)}">Удалить</button>`
                  : ''
              }
            </div>
          </div>
        `
        )
        .join('');
      listEl.querySelectorAll('[data-resolve-id]').forEach((b) =>
        b.addEventListener('click', () => toggleResolveComment(b.dataset.resolveId))
      );
      listEl.querySelectorAll('[data-delete-id]').forEach((b) =>
        b.addEventListener('click', () => deleteComment(b.dataset.deleteId))
      );
    }
  }

  function openBlockModal(copyId) {
    if (!registry.has(copyId)) return;
    activeBlockId = copyId;
    modalBackdrop.querySelector('#crSaveStatus').textContent = '';
    modalBackdrop.querySelector('#crCommentInput').value = '';
    const meta = registry.get(copyId);
    const blockDoc = allBlocks[copyId];
    const isEdited = Boolean(blockDoc && blockDoc.isEdited);
    modalBackdrop.querySelector('#crTextEditor').value = isEdited ? blockDoc.currentText : meta.originalText;
    renderEditorModalContent();
    modalBackdrop.classList.add('open');
  }

  function closeEditorModal() {
    activeBlockId = null;
    modalBackdrop.classList.remove('open');
  }

  modalBackdrop.querySelector('#crModalClose').addEventListener('click', closeEditorModal);
  modalBackdrop.addEventListener('click', (e) => {
    if (e.target === modalBackdrop) closeEditorModal();
  });

  modalBackdrop.querySelector('#crSaveEditBtn').addEventListener('click', async () => {
    if (!activeBlockId) return;
    const name = ensureNameOrWarn();
    if (!name) return;
    const newText = modalBackdrop.querySelector('#crTextEditor').value;
    await saveBlockEdit(activeBlockId, newText, name);
    modalBackdrop.querySelector('#crSaveStatus').textContent = 'Сохранено!';
    setTimeout(() => {
      const s = modalBackdrop.querySelector('#crSaveStatus');
      if (s) s.textContent = '';
    }, 2000);
  });

  modalBackdrop.querySelector('#crRevertBtn').addEventListener('click', async () => {
    if (!activeBlockId) return;
    const name = ensureNameOrWarn();
    if (!name) return;
    await revertBlockEdit(activeBlockId, name);
    const meta = registry.get(activeBlockId);
    if (meta) modalBackdrop.querySelector('#crTextEditor').value = meta.originalText;
  });

  modalBackdrop.querySelector('#crSendCommentBtn').addEventListener('click', async () => {
    if (!activeBlockId) return;
    const name = ensureNameOrWarn();
    if (!name) return;
    const inp = modalBackdrop.querySelector('#crCommentInput');
    if (!inp.value.trim()) {
      inp.focus();
      return;
    }
    const text = inp.value;
    inp.value = '';
    await addComment(activeBlockId, text, name);
  });

  // Drawer interactions
  function jumpToBlock(blockId) {
    drawerBackdrop.classList.remove('open');
    const meta = registry.get(blockId);
    if (!meta) return;
    const el = meta.el;

    // Expand closed accordion (V3) or switch folder tab (V2) if inside hidden panel
    const closedRow = el.closest('.matrix-row:not(.open)');
    if (closedRow) {
      const trig = closedRow.querySelector('.matrix-trigger');
      if (trig) trig.click();
    }
    const folderPanel = el.closest('.folder-panel:not(.active)');
    if (folderPanel && folderPanel.id) {
      const key = folderPanel.id.replace('panel-', '');
      const tabBtn = document.querySelector(`.folder-tab[data-tab="${key}"]`);
      if (tabBtn) tabBtn.click();
    }

    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('cr-highlight');
    void el.offsetWidth;
    el.classList.add('cr-highlight');
    setTimeout(() => el.classList.remove('cr-highlight'), 2000);
  }

  function renderDrawerList() {
    const body = drawerBackdrop.querySelector('#crDrawerBody');
    if (!body) return;
    const items = [];

    if (drawerFilter === 'all' || drawerFilter === 'edits') {
      Object.values(allBlocks)
        .filter((b) => b && b.variant === variantId && b.isEdited)
        .forEach((b) => {
          items.push({
            sortTs: Number(b.updatedAt && b.updatedAt.toMillis ? b.updatedAt.toMillis() : b.updatedAt || 0),
            kind: 'edit',
            blockId: b.blockId,
            sectionTitle: b.sectionTitle || 'Раздел',
            author: b.updatedByName || 'Коллега',
            ts: b.updatedAt,
            text: `Было: «${(b.originalText || '').slice(0, 90)}» → Стало: «${(b.currentText || '').slice(0, 120)}»`
          });
        });
    }

    if (drawerFilter !== 'edits') {
      allEvents
        .filter((e) => e && e.variant === variantId && e.type === 'comment')
        .filter((e) => {
          if (drawerFilter === 'open') return !e.resolved;
          if (drawerFilter === 'resolved') return Boolean(e.resolved);
          return true;
        })
        .forEach((c) => {
          items.push({
            sortTs: Number(c.createdAt && c.createdAt.toMillis ? c.createdAt.toMillis() : c.createdAt || 0),
            kind: c.resolved ? 'resolved' : 'open',
            blockId: c.blockId,
            sectionTitle: c.sectionTitle || 'Раздел',
            author: c.authorName || 'Коллега',
            ts: c.createdAt,
            text: c.text
          });
        });
    }

    items.sort((a, b) => b.sortTs - a.sortTs);

    if (items.length === 0) {
      body.innerHTML =
        '<div style="font-size:14px;color:#5C534C;padding:24px 0;text-align:center;">По текущему варианту пока нет правок и комментариев. Нажмите на любой текст на странице, чтобы предложить формулировку.</div>';
      return;
    }

    body.innerHTML = items
      .map((it) => {
        const tag =
          it.kind === 'edit' ? '✏️ Правка текста' : it.kind === 'resolved' ? '✓ Решён' : '💬 Комментарий';
        return `
        <div class="cr-drawer-item" data-jump-id="${escapeHtml(it.blockId)}">
          <div class="cr-drawer-item-head">
            <span class="cr-drawer-item-title">${tag} · ${escapeHtml(it.sectionTitle)}</span>
            <span>${escapeHtml(it.author)} · ${formatTs(it.ts)}</span>
          </div>
          <p>${escapeHtml(it.text)}</p>
        </div>
      `;
      })
      .join('');

    body.querySelectorAll('[data-jump-id]').forEach((el) =>
      el.addEventListener('click', () => jumpToBlock(el.dataset.jumpId))
    );
  }

  drawerBackdrop.querySelector('#crDrawerClose').addEventListener('click', () => drawerBackdrop.classList.remove('open'));
  drawerBackdrop.addEventListener('click', (e) => {
    if (e.target === drawerBackdrop) drawerBackdrop.classList.remove('open');
  });
  drawerBackdrop.querySelectorAll('.cr-dtab').forEach((btn) => {
    btn.addEventListener('click', () => {
      drawerBackdrop.querySelectorAll('.cr-dtab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      drawerFilter = btn.dataset.filter;
      renderDrawerList();
    });
  });

  drawerBackdrop.querySelector('#crCopyMdBtn').addEventListener('click', async () => {
    const md = buildMarkdownSummary();
    try {
      await navigator.clipboard.writeText(md);
      const b = drawerBackdrop.querySelector('#crCopyMdBtn');
      b.textContent = '✓ Скопировано!';
      setTimeout(() => (b.textContent = '📋 Скопировать сводку'), 2000);
    } catch (_) {
      downloadMarkdownSummary();
    }
  });
  drawerBackdrop.querySelector('#crDownloadMdBtn').addEventListener('click', downloadMarkdownSummary);

  // Page click listener for inline editing
  document.addEventListener(
    'click',
    (e) => {
      if (!editMode) return;
      if (e.target.closest('.cr-ignore, form, .modal-backdrop, .modal-bg, .cr-modal-backdrop, .cr-drawer-backdrop')) return;
      if (e.target.closest('a[href], input, textarea, label, .m-toggle, [data-open-modal], .cf-btn, .filter-tab, .folder-tab')) return;
      const targetBlock = e.target.closest('[data-copy-id]');
      if (!targetBlock) return;
      e.preventDefault();
      e.stopPropagation();
      openBlockModal(targetBlock.dataset.copyId);
    },
    true
  );

  // Storage & postMessage sync
  window.addEventListener('storage', (e) => {
    if (e.key === LOCAL_BLOCKS_KEY || e.key === LOCAL_EVENTS_KEY || e.key === LOCAL_VOTES_KEY || e.key === NAME_KEY) {
      loadLocalCache();
      applyDomState();
    }
  });

  window.addEventListener('message', (e) => {
    const msg = e.data;
    if (!msg || typeof msg !== 'object' || !String(msg.type || '').startsWith('cr:cmd')) return;
    if (msg.cmd === 'setMode') {
      editMode = Boolean(msg.value);
      applyDomState();
    } else if (msg.cmd === 'openDrawer') {
      drawerBackdrop.classList.add('open');
      renderDrawerList();
    } else if (msg.cmd === 'setAuthor') {
      setAuthorName(msg.value);
      applyDomState();
    } else if (msg.cmd === 'jumpToBlock' && msg.blockId) {
      jumpToBlock(msg.blockId);
    } else if (msg.cmd === 'downloadMd') {
      downloadMarkdownSummary();
    }
  });

  // ------------------------------------------------------------------------
  // 7. Connect Firebase Realtime (when configured)
  // ------------------------------------------------------------------------
  async function initFirebaseSync() {
    const cfg = window.SISTERS_FIREBASE_CONFIG;
    if (!cfg || !cfg.apiKey || !cfg.projectId) {
      syncMode = 'local';
      applyDomState();
      return;
    }

    syncMode = 'connecting';
    notifyParent();

    try {
      const [{ initializeApp }, authMod, fsMod] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js'),
        import('https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js')
      ]);

      const app = initializeApp(cfg);
      const auth = authMod.getAuth(app);
      const db = fsMod.getFirestore(app);
      const cred = await authMod.signInAnonymously(auth);
      authUid = cred.user.uid;

      firebaseApi = {
        db,
        doc: fsMod.doc,
        setDoc: fsMod.setDoc,
        addDoc: fsMod.addDoc,
        updateDoc: fsMod.updateDoc,
        deleteDoc: fsMod.deleteDoc,
        collection: fsMod.collection,
        serverTimestamp: fsMod.serverTimestamp
      };

      fsMod.onSnapshot(
        fsMod.collection(db, 'copy_blocks'),
        (snap) => {
          const next = {};
          snap.forEach((d) => {
            next[d.id] = d.data();
          });
          allBlocks = next;
          syncMode = 'cloud';
          saveLocalCache();
          applyDomState();
        },
        (err) => {
          console.warn('Firestore blocks listener error:', err);
        }
      );

      fsMod.onSnapshot(
        fsMod.query(fsMod.collection(db, 'copy_events'), fsMod.orderBy('createdAt', 'desc')),
        (snap) => {
          const list = [];
          snap.forEach((d) => {
            list.push({ id: d.id, ...d.data() });
          });
          allEvents = list;
          syncMode = 'cloud';
          saveLocalCache();
          applyDomState();
        },
        (err) => {
          console.warn('Firestore events listener error:', err);
        }
      );

      fsMod.onSnapshot(
        fsMod.collection(db, 'copy_votes'),
        (snap) => {
          const next = {};
          snap.forEach((d) => {
            next[d.id] = d.data();
          });
          allVotes = next;
          syncMode = 'cloud';
          saveLocalCache();
          applyDomState();
        },
        (err) => {
          console.warn('Firestore votes listener error:', err);
        }
      );
    } catch (err) {
      console.warn('Firebase init failed, using local fallback:', err);
      syncMode = 'local';
      applyDomState();
    }
  }

  applyDomState();
  initFirebaseSync();

  // Check if URL hash asks to jump directly to a block
  if (window.location.hash && window.location.hash.startsWith('#cr-jump=')) {
    const targetId = decodeURIComponent(window.location.hash.replace('#cr-jump=', ''));
    setTimeout(() => jumpToBlock(targetId), 250);
  }
})();
