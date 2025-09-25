#!/usr/bin/env node

/**
 * Content Update Agent for Telegram Bot
 * Controls your existing telegram bot to send daily product updates
 */

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const cheerio = require('cheerio');
const { CronJob } = require('cron');
const CatalogManager = require('./catalog');

class ContentUpdateAgent {
    constructor() {
        this.config = this.loadConfig();
        this.setupLogging();
        this.catalog = new CatalogManager();

        // Path to your telegram bot directory
        this.botPath = path.join(__dirname, '../telegram_bot');

        console.log('🤖 Content Update Agent initialized');
    }

    loadConfig() {
        const configPath = path.join(__dirname, 'config.json');
        try {
            const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

            // Load bot configuration from telegram_bot directory
            const botEnvPath = path.join(__dirname, '../telegram_bot/.env');
            if (fs.existsSync(botEnvPath)) {
                const botEnv = this.parseEnvFile(botEnvPath);
                config.bot_token = botEnv.TELEGRAM_BOT_TOKEN;
                config.admin_user_id = botEnv.ADMIN_USER_ID;
                config.promotion_channel_id = botEnv.PROMOTION_CHANNEL_ID;
            }

            return config;
        } catch (error) {
            console.error('Config loading error:', error.message);
            return {
                update_schedule: '09:00',
                max_content_length: 4000,
                rate_limit_delay: 2,
                bot_token: '',
                admin_user_id: '',
                promotion_channel_id: ''
            };
        }
    }

    parseEnvFile(filePath) {
        const env = {};
        const content = fs.readFileSync(filePath, 'utf8');

        content.split('\n').forEach(line => {
            const match = line.match(/^([^=]+)=(.*)$/);
            if (match) {
                env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
            }
        });

        return env;
    }

    setupLogging() {
        this.log = {
            info: (msg) => console.log(`[${new Date().toISOString()}] INFO: ${msg}`),
            error: (msg) => console.error(`[${new Date().toISOString()}] ERROR: ${msg}`),
            success: (msg) => console.log(`[${new Date().toISOString()}] ✅ ${msg}`)
        };
    }

    async extractContentFromUrl(url) {
        try {
            this.log.info(`Extracting content from: ${url}`);

            const response = await axios.get(url, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                },
                timeout: 30000
            });

            const $ = cheerio.load(response.data);

            // Remove unwanted elements
            $('script, style, nav, footer, header, .ads, .advertisement').remove();

            // Try to find main content
            let content = null;
            const selectors = [
                'article',
                '[role="main"]',
                '.content',
                '.post-content',
                '.entry-content',
                'main',
                '.main-content',
                '.post-body'
            ];

            for (const selector of selectors) {
                const element = $(selector).first();
                if (element.length && element.text().trim().length > 100) {
                    content = element;
                    break;
                }
            }

            if (!content) {
                content = $('body');
            }

            const title = $('title').text().trim() || $('h1').first().text().trim() || 'No Title';
            const text = content.text().replace(/\s+/g, ' ').trim();

            // Truncate if too long
            const finalContent = text.length > this.config.max_content_length
                ? text.substring(0, this.config.max_content_length) + '...'
                : text;

            return {
                url,
                title,
                content: finalContent,
                timestamp: new Date().toISOString()
            };

        } catch (error) {
            this.log.error(`Failed to extract content from ${url}: ${error.message}`);
            return null;
        }
    }

    formatMessageForTelegram(contentData) {
        if (!contentData) return null;

        let message = `📰 *${this.escapeMarkdown(contentData.title)}*\n\n`;
        message += `${this.escapeMarkdown(contentData.content)}\n\n`;
        message += `🔗 [Read more](${contentData.url})\n`;
        message += `⏰ Updated: ${new Date(contentData.timestamp).toLocaleString()}`;

        return message;
    }

    escapeMarkdown(text) {
        // Escape Telegram markdown special characters
        return text.replace(/[_*[\]()~`>#+=|{}.!-]/g, '\\$&');
    }

    async sendToTelegramBot(message, chatId = null) {
        if (!this.config.bot_token) {
            this.log.error('Bot token not configured');
            return false;
        }

        const targetChatId = chatId || this.config.promotion_channel_id || this.config.admin_user_id;

        if (!targetChatId) {
            this.log.error('No chat ID configured for sending messages');
            return false;
        }

        try {
            const url = `https://api.telegram.org/bot${this.config.bot_token}/sendMessage`;

            const response = await axios.post(url, {
                chat_id: targetChatId,
                text: message,
                parse_mode: 'Markdown',
                disable_web_page_preview: false
            });

            if (response.data.ok) {
                this.log.success('Message sent to Telegram successfully');
                return true;
            } else {
                this.log.error(`Telegram API error: ${response.data.description}`);
                return false;
            }

        } catch (error) {
            this.log.error(`Failed to send message to Telegram: ${error.message}`);
            return false;
        }
    }

    async processLink(url, category = 'general') {
        this.log.info(`Processing link: ${url}`);

        // Extract content
        const contentData = await this.extractContentFromUrl(url);
        if (!contentData) {
            this.log.error(`Failed to extract content from ${url}`);
            return false;
        }

        // Add to catalog instead of sending message
        try {
            const productData = {
                title: contentData.title,
                description: this.generateDescription(contentData.content),
                content: contentData.content,
                url: contentData.url,
                category: category,
                tags: this.extractTags(contentData.title + ' ' + contentData.content)
            };

            const result = await this.catalog.addProduct(productData);

            if (result.id || result.changes > 0) {
                this.log.success(`Product added/updated in catalog: ${contentData.title}`);
                return true;
            } else {
                this.log.error('Failed to add product to catalog');
                return false;
            }
        } catch (error) {
            this.log.error(`Database error: ${error.message}`);
            return false;
        }
    }

    generateDescription(content) {
        // Generate a short description from content (first 200 chars)
        const description = content
            .replace(/\s+/g, ' ')
            .trim()
            .substring(0, 200);

        return description.length < content.length ? description + '...' : description;
    }

    extractTags(text) {
        // Simple tag extraction - you can enhance this
        const commonTags = [
            'product', 'update', 'news', 'announcement', 'release',
            'feature', 'launch', 'technology', 'business', 'marketing',
            'software', 'app', 'service', 'tool', 'platform'
        ];

        const foundTags = commonTags.filter(tag =>
            text.toLowerCase().includes(tag.toLowerCase())
        );

        return foundTags.join(', ');
    }

    async processLinksFromFile(filePath) {
        try {
            if (!fs.existsSync(filePath)) {
                this.log.error(`Links file not found: ${filePath}`);
                return 0;
            }

            const content = fs.readFileSync(filePath, 'utf8');
            const links = content.split('\n')
                .map(line => line.trim())
                .filter(line => line && !line.startsWith('#') && line.startsWith('http'));

            if (links.length === 0) {
                this.log.info('No valid links found in file');
                return 0;
            }

            this.log.info(`Processing ${links.length} links from file`);

            let successCount = 0;
            for (const link of links) {
                const success = await this.processLink(link);
                if (success) {
                    successCount++;
                }

                // Rate limiting
                await new Promise(resolve => setTimeout(resolve, this.config.rate_limit_delay * 1000));
            }

            this.log.success(`Processed ${successCount}/${links.length} links successfully`);
            return successCount;

        } catch (error) {
            this.log.error(`Error processing links from file: ${error.message}`);
            return 0;
        }
    }

    async processScrapyJSON(filePath) {
        try {
            if (!fs.existsSync(filePath)) {
                this.log.error(`Scrapy JSON file not found: ${filePath}`);
                return 0;
            }

            const content = fs.readFileSync(filePath, 'utf8');
            const scrapedData = JSON.parse(content);

            if (!Array.isArray(scrapedData)) {
                this.log.error('Invalid JSON format - expected array of objects');
                return 0;
            }

            this.log.info(`Processing ${scrapedData.length} scraped items from JSON`);

            let successCount = 0;
            for (const item of scrapedData) {
                try {
                    const productData = {
                        title: item.title || 'No Title',
                        description: item.description || this.generateDescription(item.content || ''),
                        content: item.content || '',
                        url: item.url,
                        category: item.category || 'general',
                        tags: this.extractTags((item.title || '') + ' ' + (item.content || ''))
                    };

                    const result = await this.catalog.addProduct(productData);

                    if (result.id || result.changes > 0) {
                        successCount++;
                        this.log.info(`✓ Added: ${productData.title}`);
                    } else {
                        this.log.error(`✗ Failed: ${productData.title}`);
                    }

                    // Rate limiting
                    await new Promise(resolve => setTimeout(resolve, 100));

                } catch (error) {
                    this.log.error(`Error processing item ${item.url}: ${error.message}`);
                }
            }

            this.log.success(`Processed ${successCount}/${scrapedData.length} items successfully`);
            return successCount;

        } catch (error) {
            this.log.error(`Error processing Scrapy JSON: ${error.message}`);
            return 0;
        }
    }

    async bulkProcessUrls(urls, category = 'general') {
        this.log.info(`Bulk processing ${urls.length} URLs with category: ${category}`);

        let successCount = 0;
        for (const url of urls) {
            try {
                const success = await this.processLink(url, category);
                if (success) {
                    successCount++;
                }

                // Rate limiting
                await new Promise(resolve => setTimeout(resolve, this.config.rate_limit_delay * 1000));

            } catch (error) {
                this.log.error(`Error processing URL ${url}: ${error.message}`);
            }
        }

        this.log.success(`Bulk processed ${successCount}/${urls.length} URLs successfully`);
        return successCount;
    }

    async scheduledUpdate() {
        this.log.info('🔄 Running scheduled content update');

        const linksFile = path.join(__dirname, 'daily_links.txt');
        await this.processLinksFromFile(linksFile);

        this.log.success('Scheduled update completed');
    }

    startScheduler() {
        const [hour, minute] = this.config.update_schedule.split(':').map(Number);
        const cronPattern = `${minute} ${hour} * * *`; // Daily at specified time

        const job = new CronJob(cronPattern, () => {
            this.scheduledUpdate();
        }, null, true);

        this.log.success(`Scheduler started - Daily updates at ${this.config.update_schedule}`);
        this.log.info('Agent is running... Press Ctrl+C to stop');

        // Keep the process running
        process.stdin.resume();

        // Handle graceful shutdown
        process.on('SIGINT', () => {
            this.log.info('Shutting down gracefully...');
            job.destroy();
            process.exit(0);
        });
    }

    // Integration with existing bot's promotion system
    async integrateWithBotPromotion(message) {
        try {
            // This method integrates with your bot's PromoManager
            const botModulePath = path.join(this.botPath, 'src/services/promoManager.js');

            if (fs.existsSync(botModulePath)) {
                // Import the existing PromoManager if available
                const PromoManager = require(botModulePath);
                const TelegramBot = require('node-telegram-bot-api');

                const bot = new TelegramBot(this.config.bot_token, { polling: false });
                const promoManager = new PromoManager(bot);

                await promoManager.sendPromotion(message);
                return true;
            } else {
                // Fallback to direct API call
                return await this.sendToTelegramBot(message);
            }
        } catch (error) {
            this.log.error(`Integration error: ${error.message}`);
            // Fallback to direct sending
            return await this.sendToTelegramBot(message);
        }
    }
}

// Command line interface
async function main() {
    const args = process.argv.slice(2);

    if (args.length === 0) {
        console.log(`
🤖 Content Update Agent for Telegram Bot

Usage:
  node main.js <url>                    # Process single URL
  node main.js --file <file_path>       # Process URLs from file
  node main.js --schedule               # Start scheduled updates
  node main.js --test                   # Test bot connection

Examples:
  node main.js https://example.com/article
  node main.js --file daily_links.txt
  node main.js --schedule
        `);
        return;
    }

    const agent = new ContentUpdateAgent();

    try {
        switch (args[0]) {
            case '--schedule':
                agent.startScheduler();
                break;

            case '--file':
                if (args.length < 2) {
                    console.log('Error: Please specify a file path');
                    return;
                }
                await agent.processLinksFromFile(args[1]);
                break;

            case '--scrapy':
                if (args.length < 2) {
                    console.log('Error: Please specify a JSON file path');
                    return;
                }
                await agent.processScrapyJSON(args[1]);
                break;

            case '--bulk':
                if (args.length < 3) {
                    console.log('Error: Usage: --bulk "url1,url2,url3" category');
                    return;
                }
                const urls = args[1].split(',').map(url => url.trim());
                const category = args[2] || 'general';
                await agent.bulkProcessUrls(urls, category);
                break;

            case '--test':
                console.log('Testing bot connection...');
                const testMessage = '🔧 Content Update Agent - Connection Test';
                const testSuccess = await agent.sendToTelegramBot(testMessage);
                console.log(testSuccess ? '✅ Test successful' : '❌ Test failed');
                break;

            default:
                // Single URL
                const url = args[0];
                if (!url.startsWith('http')) {
                    console.log('Error: Please provide a valid URL starting with http or https');
                    return;
                }

                const processSuccess = await agent.processLink(url);
                console.log(processSuccess ? '✅ Content processed successfully' : '❌ Failed to process content');
                break;
        }
    } catch (error) {
        console.error('❌ Error:', error.message);
        process.exit(1);
    }
}

if (require.main === module) {
    main();
}

module.exports = ContentUpdateAgent;