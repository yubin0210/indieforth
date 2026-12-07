document.addEventListener('click', async event => {
  const button = event.target.closest('button[data-copy]');
  if (!button) return;
  try {
    await navigator.clipboard.writeText(button.dataset.copy);
    button.textContent = '복사됨';
    setTimeout(() => { button.textContent = '복사'; }, 1500);
  } catch {
    const input = button.parentElement.querySelector('input');
    if (input) {
      input.focus();
      input.select();
      return;
    }
    const code = button.parentElement.querySelector('code');
    if (code) {
      const range = document.createRange();
      range.selectNodeContents(code);
      document.getSelection()?.removeAllRanges();
      document.getSelection()?.addRange(range);
    }
  }
});

for (const input of document.querySelectorAll('[data-cover-input]')) {
  const preview = input.closest('.upload-box').querySelector('[data-cover-preview]');
  let imageUrl;
  input.addEventListener('change', () => {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    const file = input.files[0];
    input.setCustomValidity(file?.size > 2 * 1024 * 1024 ? '2MB 이하의 이미지를 골라주세요.' : '');
    preview.hidden = !file || !input.validity.valid;
    if (preview.hidden) {
      preview.removeAttribute('src');
      input.reportValidity();
      return;
    }
    imageUrl = URL.createObjectURL(file);
    preview.src = imageUrl;
  });
}
