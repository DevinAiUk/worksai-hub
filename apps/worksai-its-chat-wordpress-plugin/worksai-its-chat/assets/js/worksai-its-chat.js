(function() {
  'use strict';

  function initFloatingWidget() {
    var trigger = document.getElementById('wai-its-bubble-trigger');
    var drawer = document.getElementById('wai-its-chat-drawer');
    var container = document.getElementById('wai-its-floating-container');
    if (!trigger || !drawer || !container) return;

    var closeBtn = drawer.querySelector('.wai-its-close-btn');
    var dismissBtn = container.querySelector('.wai-its-bubble-dismiss');
    var input = document.getElementById('wai-its-drawer-input');

    function setOpen(open) {
      if (open) {
        drawer.removeAttribute('hidden');
        trigger.setAttribute('aria-expanded', 'true');
        if (input) input.focus();
      } else {
        drawer.setAttribute('hidden', 'hidden');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.focus();
      }
    }

    trigger.addEventListener('click', function() {
      var isHidden = drawer.hasAttribute('hidden');
      setOpen(isHidden);
    });

    if (closeBtn) {
      closeBtn.addEventListener('click', function() {
        setOpen(false);
      });
    }

    if (dismissBtn) {
      dismissBtn.addEventListener('click', function() {
        container.style.display = 'none';
      });
    }

    document.addEventListener('keydown', function(e) {
      if (e.key === 'Escape' && !drawer.hasAttribute('hidden')) {
        setOpen(false);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFloatingWidget);
  } else {
    initFloatingWidget();
  }
})();
