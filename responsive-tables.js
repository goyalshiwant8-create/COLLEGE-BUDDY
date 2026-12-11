/**
 * College Buddy — Responsive Table Cards (responsive-tables.js)
 * Copies each table's header labels onto its cells and lets the shared CSS
 * reflow rows into labelled cards on narrow screens. No data or auth logic.
 */
(function () {
  'use strict';

  function getHeaderLabels(table) {
    return Array.prototype.map.call(table.querySelectorAll('thead th'), function (th) {
      return String(th.textContent || '').replace(/\s+/g, ' ').trim();
    });
  }

  function wrapCellValue(cell) {
    var existing = null;
    for (var child = cell.firstElementChild; child; child = child.nextElementSibling) {
      if (child.classList.contains('nb-cell-value')) {
        existing = child;
        break;
      }
    }

    if (existing) {
      // Keep the wrapper as the single content holder if a renderer added nodes.
      Array.prototype.slice.call(cell.childNodes).forEach(function (node) {
        if (node !== existing) existing.appendChild(node);
      });
      return;
    }

    var wrapper = document.createElement('div');
    wrapper.className = 'nb-cell-value';
    if (cell.querySelector('.star-rating')) {
      wrapper.classList.add('nb-cell-inline');
    }
    while (cell.firstChild) {
      wrapper.appendChild(cell.firstChild);
    }
    cell.appendChild(wrapper);
  }

  function decorateTable(table) {
    if (!table || table.tagName !== 'TABLE' || !table.classList.contains('nb-table')) return;

    var labels = getHeaderLabels(table);
    if (!labels.length) return;

    table.classList.add('nb-table-stack');
    var container = table.closest('.nb-table-container');
    if (container) container.classList.add('nb-table-stack-container');

    Array.prototype.forEach.call(table.querySelectorAll('tbody tr'), function (row) {
      Array.prototype.forEach.call(row.children, function (cell, index) {
        if (cell.tagName !== 'TD') return;
        var colspan = parseInt(cell.getAttribute('colspan') || '1', 10);
        var label = colspan > 1 ? '' : (labels[index] || '');
        if (cell.getAttribute('data-label') !== label) {
          cell.setAttribute('data-label', label);
        }
        if (label) wrapCellValue(cell);
        if (cell.querySelector('.status-btn-group')) {
          cell.classList.add('nb-cell-status');
        }
      });
    });
  }

  function decorateAll() {
    Array.prototype.forEach.call(document.querySelectorAll('table.nb-table'), decorateTable);
  }

  function observeTables() {
    if (!document.body || typeof MutationObserver === 'undefined') return;

    var scheduled = false;
    var observer = new MutationObserver(function (mutations) {
      var relevant = mutations.some(function (mutation) {
        var node = mutation.target;
        var el = node && node.nodeType === 1 ? node : node && node.parentElement;
        return mutation.type === 'childList' && el && el.closest && el.closest('table.nb-table');
      });
      if (!relevant || scheduled) return;

      scheduled = true;
      window.requestAnimationFrame(function () {
        scheduled = false;
        decorateAll();
      });
    });

    observer.observe(document.body, { childList: true, subtree: true });
  }

  function init() {
    decorateAll();
    observeTables();
  }

  window.CollegeBuddyTables = { refresh: decorateAll };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
