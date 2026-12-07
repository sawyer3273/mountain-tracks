module.exports = {
  apps: [{
    name: 'mountain-tracks',
    script: '.output/server/index.mjs',
    cwd: '/srv/mountain-tracks',
    env: { NODE_ENV: 'production', HOST: '127.0.0.1', PORT: 3000 }
  }]
}