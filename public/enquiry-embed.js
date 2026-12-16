(function () {
  var script = document.currentScript;
  if (!script) return;
  var formSlug = script.getAttribute('data-form') || 'studio';
  var baseUrl = new URL(script.src).origin;
  var target =
    document.querySelector('[data-crafted-notion-enquiry="' + formSlug + '"]') ||
    script.parentElement;
  if (!target) return;

  var iframe = document.createElement('iframe');
  iframe.src = baseUrl + '/enquiry/' + encodeURIComponent(formSlug);
  iframe.title = 'Crafted Notion Enquiry Form';
  iframe.style.width = '100%';
  iframe.style.minHeight = '680px';
  iframe.style.border = '0';
  iframe.style.borderRadius = '12px';
  iframe.loading = 'lazy';
  target.appendChild(iframe);
})();
