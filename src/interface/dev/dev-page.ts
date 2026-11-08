import { FONT, GROUND } from '../../infrastructure/diagram-palette';

/** The dev page: the live presentation plus the reload client. The presentation SVG itself stays script-free. */
export const devPageHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Kassandra dev</title>
  <style>
    body { margin: 0; overflow: hidden; background: ${GROUND}; font-family: ${FONT}; }
    object { display: block; position: fixed; inset: 0; width: 100%; height: 100%; border: none; }
    #banner { position: fixed; top: 0; left: 0; right: 0; display: flex; gap: 12px; align-items: flex-start;
      padding: 10px 16px; background: #c62828; color: #fff; }
    #banner[hidden] { display: none; }
    #banner pre { flex: 1; margin: 0; white-space: pre-wrap; font: 13px/1.4 ui-monospace, monospace; }
    #banner button { border: none; background: transparent; color: #fff; font-size: 20px; cursor: pointer; }
  </style>
</head>
<body>
  <object id="presentation" type="image/svg+xml" data="/presentation.svg"></object>
  <div id="banner" role="alert" hidden><pre id="banner-message"></pre><button id="banner-close" aria-label="Dismiss">&times;</button></div>
  <script>
    const presentation = document.getElementById('presentation');
    const banner = document.getElementById('banner');
    const bannerMessage = document.getElementById('banner-message');
    const currentHash = () => {
      try {
        return presentation.contentDocument ? presentation.contentDocument.location.hash : '';
      } catch {
        return '';
      }
    };
    const events = new EventSource('/events');
    events.addEventListener('built', (event) => {
      const { build } = JSON.parse(event.data);
      presentation.data = '/presentation.svg?v=' + build + currentHash();
      banner.hidden = true;
    });
    events.addEventListener('error', (event) => {
      if (!event.data) return; // connection errors carry no data; EventSource reconnects by itself
      bannerMessage.textContent = JSON.parse(event.data).message;
      banner.hidden = false;
    });
    document.getElementById('banner-close').addEventListener('click', () => { banner.hidden = true; });
  </script>
</body>
</html>
`;
