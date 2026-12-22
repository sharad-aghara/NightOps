import http from 'node:http';

export class PrometheusClient {
  private prometheusUrl: string;

  constructor(prometheusUrl: string = 'http://localhost:9090') {
    this.prometheusUrl = prometheusUrl;
  }

  async queryMetric(query: string): Promise<any> {
    const url = `${this.prometheusUrl}/api/v1/query?query=${encodeURIComponent(query)}`;
    return new Promise((resolve, reject) => {
      http.get(url, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try {
            const json = JSON.parse(data);
            resolve(json);
          } catch (e) {
            reject(e);
          }
        });
      }).on('error', reject);
    });
  }
}
