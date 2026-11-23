import { config } from './config.js';
import { createApp } from './app.js';
import { startWorker } from './pipeline/worker.js';

createApp().listen(config.PORT, () => {
    console.log(`Backend running on http://localhost:${config.PORT}`);
    console.log(`Connect accounts: http://localhost:${config.PORT}/connect.html`);
    console.log(`Nango webhook:    ${config.PUBLIC_URL || '<PUBLIC_URL>'}/webhooks/nango`);
});

startWorker();
