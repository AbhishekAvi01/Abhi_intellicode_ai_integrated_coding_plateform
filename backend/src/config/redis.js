const { createClient }  = require('redis');

const redisClient = createClient({
    username: 'default',
    password: process.env.REDIS_PASS,
    socket: {
        host: 'redis-17511.c14.us-east-1-2.ec2.cloud.redislabs.com',
        port: 17511
    }
});

module.exports = redisClient;