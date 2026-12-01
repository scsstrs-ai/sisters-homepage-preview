// Shared UI behaviour for platform variants 8–11: mobile menu, direction chips, modal and demo forms.
(function () {
  const sheet = document.getElementById('mobileSheet');
  const burger = document.getElementById('burgerBtn');
  const closeSheet = document.getElementById('closeSheet');
  if (sheet && burger) burger.addEventListener('click', () => sheet.classList.add('open'));
  if (sheet && closeSheet) closeSheet.addEventListener('click', () => sheet.classList.remove('open'));
  if (sheet) sheet.querySelectorAll('.s-link').forEach((a) => a.addEventListener('click', () => sheet.classList.remove('open')));

  function syncChips(group) {
    const hidden = group.closest('form') && group.closest('form').querySelector('input[name="direction"]');
    if (hidden) hidden.value = Array.from(group.querySelectorAll('.chip-btn.active')).map((b) => b.dataset.val).join(', ');
  }
  document.querySelectorAll('[data-chips]').forEach((group) => {
    syncChips(group);
    group.querySelectorAll('.chip-btn').forEach((b) => b.addEventListener('click', () => {
      if (b.classList.contains('active') && group.querySelectorAll('.chip-btn.active').length <= 1) return;
      b.classList.toggle('active');
      syncChips(group);
    }));
  });

  const modalBg = document.getElementById('modalBg');
  const modalForm = document.getElementById('modalForm');
  const modalSuccess = document.getElementById('modalSuccess');
  const modalTitle = document.getElementById('modalTitle');
  const defaultTitle = modalTitle ? modalTitle.textContent : 'Обсудить проект';
  document.querySelectorAll('[data-open-modal]').forEach((btn) => btn.addEventListener('click', (e) => {
    e.preventDefault();
    if (sheet) sheet.classList.remove('open');
    const pre = btn.getAttribute('data-open-modal');
    if (modalTitle) modalTitle.textContent = pre ? pre : defaultTitle;
    if (modalForm) modalForm.style.display = 'grid';
    if (modalSuccess) modalSuccess.classList.remove('open');
    if (modalBg) modalBg.classList.add('open');
  }));
  const modalX = document.getElementById('modalX');
  if (modalX) modalX.addEventListener('click', () => modalBg.classList.remove('open'));
  if (modalBg) modalBg.addEventListener('click', (e) => { if (e.target === modalBg) modalBg.classList.remove('open'); });
  if (modalForm) modalForm.addEventListener('submit', (e) => { e.preventDefault(); modalForm.style.display = 'none'; modalSuccess.classList.add('open'); });

  const bf = document.getElementById('briefForm');
  const bs = document.getElementById('briefSuccess');
  const reset = document.getElementById('briefReset');
  if (bf && bs) bf.addEventListener('submit', (e) => { e.preventDefault(); bf.style.display = 'none'; bs.classList.add('open'); });
  if (reset && bf && bs) reset.addEventListener('click', () => {
    bf.reset();
    const g = bf.querySelector('[data-chips]');
    if (g) { g.querySelectorAll('.chip-btn').forEach((c, i) => c.classList.toggle('active', i === 0)); syncChips(g); }
    bs.classList.remove('open');
    bf.style.display = 'grid';
  });
})();
