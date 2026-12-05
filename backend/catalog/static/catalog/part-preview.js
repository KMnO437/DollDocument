(() => {
    let dialog;
    let image;
    document.addEventListener('click', (event) => {
        const opener = event.target.closest?.('button[data-part-preview]');
        if (!opener) return;
        if (!dialog) {
            dialog = document.createElement('dialog');
            dialog.className = 'part-image-dialog';
            dialog.setAttribute('aria-label', '部件图片预览');
            const close = document.createElement('button');
            close.type = 'button';
            close.textContent = '关闭';
            close.autofocus = true;
            close.addEventListener('click', () => dialog.close());
            image = document.createElement('img');
            dialog.append(close, image);
            document.body.append(dialog);
        }
        image.alt = opener.querySelector('img').alt;
        image.src = opener.dataset.partPreview;
        dialog.showModal();
    });
})();
EOF