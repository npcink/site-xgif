(() => {
  const button = document.querySelector("body > .back-to-top");
  const returnToTop = () => {
    document.getElementById("site-top")?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  };
  document.querySelector(".list-top a")?.addEventListener("click", event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    returnToTop();
  });

  if (button) {
    const footer = document.querySelector("body > footer");
    const mobile = window.matchMedia("(max-width: 900px)");
    const isArticle = Boolean(document.querySelector("main .article-detail"));
    const desktopOnly = button.classList.contains("back-to-top--desktop");

    const update = () => {
      if (mobile.matches ? desktopOnly : !isArticle) {
        button.hidden = true;
        return;
      }
      const viewport = window.innerHeight;
      const scrollRange = document.documentElement.scrollHeight - viewport;
      const threshold = isArticle
        ? Math.min(viewport * 0.6, scrollRange * 0.75)
        : scrollRange >= viewport ? viewport : scrollRange * 0.75;
      const hidden = scrollRange < 120 || window.scrollY < threshold;
      if (button.hidden !== hidden) button.hidden = hidden;
      if (!hidden && footer) {
        const footerClearance = Math.max(0, viewport - footer.getBoundingClientRect().top + 8);
        button.style.setProperty("--back-to-top-footer-clearance", `${footerClearance}px`);
      }
    };

    button.addEventListener("click", returnToTop);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    window.addEventListener("pageshow", update);
    window.addEventListener("xgif:list-updated", update);
    update();
  }

  const dialog = document.querySelector("[data-detail-dialog]");
  const shell = dialog?.querySelector("[data-detail-shell]");
  const dialogButton = dialog?.querySelector("[data-detail-top]");
  if (!shell || !dialogButton) return;

  const mobile = window.matchMedia("(max-width: 900px)");
  const updateDialog = () => {
    if (mobile.matches) {
      dialogButton.hidden = true;
      return;
    }
    const range = shell.scrollHeight - shell.clientHeight;
    dialogButton.hidden = !dialog.open || dialog.dataset.detailKind !== "article" ||
      dialog.getAttribute("aria-busy") === "true" || range < 120 ||
      shell.scrollTop < Math.min(shell.clientHeight * 0.6, range * 0.75);
  };
  shell.addEventListener("scroll", updateDialog, { passive: true });
  window.addEventListener("resize", updateDialog);
  window.addEventListener("xgif:detail-opened", () => requestAnimationFrame(updateDialog));
  window.addEventListener("xgif:detail-closed", updateDialog);
  const returnToDialogTop = () => {
    const heading = shell.querySelector("h1");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    shell.scrollTo({ top: 0 });
  };
  dialogButton.addEventListener("click", returnToDialogTop);
  shell.querySelector("[data-detail-top-inline]")?.addEventListener("click", returnToDialogTop);
})();
