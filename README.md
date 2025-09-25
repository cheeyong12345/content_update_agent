# Content Update Agent

An AI agent that controls your existing Telegram bot to automatically process links and send daily product updates.

## Features

- 🔗 Process single URLs or multiple URLs from file
- 📰 Extract and clean content from web pages
- 🤖 Controls your existing telegram_bot to send updates
- ⏰ Schedule daily automatic updates
- 📝 Comprehensive logging
- ⚙️ Auto-detects bot configuration from your telegram_bot directory

## Setup

1. Install dependencies:
```bash
npm install
```

2. Make sure your `telegram_bot` directory is configured properly with `.env` file

3. Add your daily links to `daily_links.txt`

## Usage

### Process a single URL:
```bash
node main.js https://example.com/article
```

### Process multiple URLs from file:
```bash
node main.js --file daily_links.txt
```

### Start scheduled daily updates:
```bash
node main.js --schedule
# or
npm start
```

### Test bot connection:
```bash
node main.js --test
# or
npm test
```

## Configuration

The agent automatically reads configuration from your `telegram_bot/.env` file:
- `TELEGRAM_BOT_TOKEN`: Your bot token
- `ADMIN_USER_ID`: Your user ID
- `PROMOTION_CHANNEL_ID`: Channel to send updates to

Additional settings in `config.json`:
- `update_schedule`: Daily update time (24h format, e.g., "09:00")
- `max_content_length`: Maximum content length per message
- `rate_limit_delay`: Delay between messages (seconds)

## Integration

This agent integrates with your existing `telegram_bot` by:
- Reading bot credentials from `telegram_bot/.env`
- Using the same PromoManager service if available
- Sending messages through your configured bot

## File Structure

```
content_update_agent/
├── main.js              # Main agent script (Node.js)
├── package.json         # Node.js dependencies
├── config.json          # Configuration file
├── daily_links.txt      # Links to process daily
├── README.md           # This file
└── logs will appear in console
```