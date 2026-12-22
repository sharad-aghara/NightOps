import http from 'node:http';

interface LoadGeneratorOptions {
  url: string;
  durationMs: number;
  concurrency: number;
}

export async function runLoadGenerator(options: LoadGeneratorOptions) {
  const { url, durationMs, concurrency } = options;
  let requestCount = 0;
  let errorCount = 0;
  const latencies: number[] = [];
  const startTime = Date.now();

  console.log(`Starting load generator against ${url} for ${durationMs}ms with concurrency ${concurrency}...`);

  let activeWorkers = 0;
  let stopFlag = false;

  setTimeout(() => {
    stopFlag = true;
  }, durationMs);

  const worker = async () => {
    while (!stopFlag) {
      const reqStart = Date.now();
      try {
        await new Promise((resolve, reject) => {
          const req = http.get(url, (res) => {
            if (res.statusCode && res.statusCode >= 400) {
              errorCount++;
            }
            res.on('data', () => {});
            res.on('end', () => resolve(true));
          });
          req.on('error', (err) => {
            errorCount++;
            reject(err);
          });
          req.end();
        });
        const latency = Date.now() - reqStart;
        latencies.push(latency);
        requestCount++;
      } catch {
        // error already accounted for
      }
    }
  };

  const workers: Promise<void>[] = [];
  for (let i = 0; i < concurrency; i++) {
    workers.push(worker());
  }

  await Promise.all(workers);

  latencies.sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length * 0.5)] || 0;
  const p95 = latencies[Math.floor(latencies.length * 0.95)] || 0;
  const errorRate = requestCount > 0 ? errorCount / requestCount : 0;

  return {
    requestCount,
    errorCount,
    errorRate,
    p50,
    p95,
    durationMs: Date.now() - startTime
  };
}
