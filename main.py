#!/usr/bin/env python3
"""
AI Agent for Automatic Content Updates to Telegram Bot
Processes links and extracts content for daily product updates
"""

import os
import sys
import json
import logging
import requests
from datetime import datetime
from urllib.parse import urlparse, urljoin
from bs4 import BeautifulSoup
import schedule
import time
from pathlib import Path

class ContentUpdateAgent:
    def __init__(self, config_path='config.json'):
        self.config_path = config_path
        self.config = self.load_config()
        self.setup_logging()

    def load_config(self):
        """Load configuration from JSON file"""
        try:
            with open(self.config_path, 'r') as f:
                return json.load(f)
        except FileNotFoundError:
            print(f"Config file {self.config_path} not found. Using defaults.")
            return {
                'bot_token': '',
                'chat_id': '',
                'update_schedule': '09:00',
                'max_content_length': 4000
            }

    def setup_logging(self):
        """Setup logging configuration"""
        logging.basicConfig(
            level=logging.INFO,
            format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
            handlers=[
                logging.FileHandler('content_agent.log'),
                logging.StreamHandler(sys.stdout)
            ]
        )
        self.logger = logging.getLogger(__name__)

    def extract_content_from_url(self, url):
        """Extract relevant content from a given URL"""
        try:
            headers = {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }

            response = requests.get(url, headers=headers, timeout=30)
            response.raise_for_status()

            soup = BeautifulSoup(response.content, 'html.parser')

            # Remove unwanted elements
            for element in soup(['script', 'style', 'nav', 'footer', 'header']):
                element.decompose()

            # Extract main content
            content_selectors = [
                'article',
                '[role="main"]',
                '.content',
                '.post-content',
                '.entry-content',
                'main',
                '.main-content'
            ]

            main_content = None
            for selector in content_selectors:
                main_content = soup.select_one(selector)
                if main_content:
                    break

            if not main_content:
                main_content = soup.find('body') or soup

            # Extract text and basic formatting
            text_content = main_content.get_text(separator='\n', strip=True)

            # Clean up excessive whitespace
            lines = [line.strip() for line in text_content.split('\n') if line.strip()]
            clean_content = '\n'.join(lines)

            # Truncate if too long
            if len(clean_content) > self.config['max_content_length']:
                clean_content = clean_content[:self.config['max_content_length']] + "..."

            return {
                'url': url,
                'title': soup.title.string.strip() if soup.title else 'No Title',
                'content': clean_content,
                'timestamp': datetime.now().isoformat()
            }

        except Exception as e:
            self.logger.error(f"Error extracting content from {url}: {str(e)}")
            return None

    def format_message_for_telegram(self, content_data):
        """Format extracted content for Telegram message"""
        if not content_data:
            return None

        message = f"📰 *{content_data['title']}*\n\n"
        message += f"{content_data['content']}\n\n"
        message += f"🔗 [Read more]({content_data['url']})\n"
        message += f"⏰ Updated: {datetime.fromisoformat(content_data['timestamp']).strftime('%Y-%m-%d %H:%M')}"

        return message

    def send_to_telegram(self, message):
        """Send formatted message to Telegram bot"""
        if not self.config['bot_token'] or not self.config['chat_id']:
            self.logger.error("Bot token or chat ID not configured")
            return False

        url = f"https://api.telegram.org/bot{self.config['bot_token']}/sendMessage"

        data = {
            'chat_id': self.config['chat_id'],
            'text': message,
            'parse_mode': 'Markdown',
            'disable_web_page_preview': False
        }

        try:
            response = requests.post(url, data=data, timeout=30)
            response.raise_for_status()
            self.logger.info("Message sent successfully to Telegram")
            return True
        except Exception as e:
            self.logger.error(f"Failed to send message to Telegram: {str(e)}")
            return False

    def process_link(self, url):
        """Process a single link and send to Telegram"""
        self.logger.info(f"Processing link: {url}")

        # Extract content
        content_data = self.extract_content_from_url(url)
        if not content_data:
            self.logger.error(f"Failed to extract content from {url}")
            return False

        # Format message
        message = self.format_message_for_telegram(content_data)
        if not message:
            self.logger.error("Failed to format message")
            return False

        # Send to Telegram
        return self.send_to_telegram(message)

    def process_links_from_file(self, file_path):
        """Process multiple links from a file"""
        try:
            with open(file_path, 'r') as f:
                links = [line.strip() for line in f if line.strip() and not line.startswith('#')]

            success_count = 0
            for link in links:
                if self.process_link(link):
                    success_count += 1
                time.sleep(2)  # Rate limiting

            self.logger.info(f"Processed {success_count}/{len(links)} links successfully")
            return success_count

        except FileNotFoundError:
            self.logger.error(f"Links file {file_path} not found")
            return 0

    def scheduled_update(self):
        """Run scheduled content update"""
        self.logger.info("Running scheduled content update")
        links_file = 'daily_links.txt'
        if os.path.exists(links_file):
            self.process_links_from_file(links_file)
        else:
            self.logger.warning(f"No links file found at {links_file}")

    def start_scheduler(self):
        """Start the scheduled updates"""
        schedule.every().day.at(self.config['update_schedule']).do(self.scheduled_update)

        self.logger.info(f"Scheduler started. Daily updates at {self.config['update_schedule']}")

        while True:
            schedule.run_pending()
            time.sleep(60)

def main():
    """Main function to run the agent"""
    if len(sys.argv) < 2:
        print("Usage:")
        print("  python main.py <url>                    # Process single URL")
        print("  python main.py --file <file_path>       # Process URLs from file")
        print("  python main.py --schedule               # Start scheduled updates")
        return

    agent = ContentUpdateAgent()

    if sys.argv[1] == '--schedule':
        agent.start_scheduler()
    elif sys.argv[1] == '--file' and len(sys.argv) > 2:
        agent.process_links_from_file(sys.argv[2])
    else:
        # Single URL
        url = sys.argv[1]
        success = agent.process_link(url)
        if success:
            print("✅ Content updated successfully")
        else:
            print("❌ Failed to update content")

if __name__ == "__main__":
    main()