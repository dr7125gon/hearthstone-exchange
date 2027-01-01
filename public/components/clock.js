function updateClock() {
  document.querySelectorAll('[data-end]').forEach((e) => {
    let n = Math.max(0, Math.ceil((Number(e.dataset.end) - Date.now()) / 1000));
    e.textContent =
      Math.floor(n / 3600)
        .toString()
        .padStart(2, '0') +
      ':' +
      Math.floor((n % 3600) / 60)
        .toString()
        .padStart(2, '0') +
      ':' +
      (n % 60).toString().padStart(2, '0');
  });
}
export { updateClock };
