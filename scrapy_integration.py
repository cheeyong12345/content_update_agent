#!/usr/bin/env python3

"""
Scrapy Integration Script
Runs Scrapy spider and automatically pushes results to bot catalog
"""

import subprocess
import json
import os
import sys
from pathlib import Path

class ScrapyIntegration:
    def __init__(self):
        self.content_agent_path = Path(__file__).parent
        self.spider_path = self.content_agent_path / "scrapy_spider.py"
        self.output_file = self.content_agent_path / "scraped_products.json"

    def run_spider(self, urls, category='general', auto_categorize=False):
        """Run Scrapy spider and return output file path"""

        print(f"🕷️  Running Scrapy spider...")
        print(f"   URLs: {urls}")
        print(f"   Category: {category}")
        print(f"   Auto-categorize: {auto_categorize}")

        try:
            # Prepare command
            spider_class = "CategorySpider" if auto_categorize else "ProductSpider"

            cmd = [
                "python", str(self.spider_path),
                urls,
                category
            ]

            # Set output file in environment
            env = os.environ.copy()
            env['SCRAPY_OUTPUT'] = str(self.output_file)

            # Run spider
            result = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                env=env,
                cwd=str(self.content_agent_path)
            )

            if result.returncode == 0:
                print("✅ Scrapy spider completed successfully")
                return str(self.output_file) if self.output_file.exists() else None
            else:
                print(f"❌ Scrapy spider failed: {result.stderr}")
                return None

        except Exception as e:
            print(f"❌ Error running spider: {e}")
            return None

    def push_to_catalog(self, json_file_path):
        """Push scraped data to bot catalog using Node.js agent"""

        print(f"📋 Pushing scraped data to catalog...")

        try:
            cmd = [
                "node",
                str(self.content_agent_path / "main.js"),
                "--scrapy",
                json_file_path
            ]

            result = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                cwd=str(self.content_agent_path)
            )

            if result.returncode == 0:
                print("✅ Successfully pushed to catalog")
                print(result.stdout)
                return True
            else:
                print(f"❌ Failed to push to catalog: {result.stderr}")
                return False

        except Exception as e:
            print(f"❌ Error pushing to catalog: {e}")
            return False

    def scrape_and_update(self, urls, category='general', auto_categorize=False):
        """Complete workflow: scrape URLs and update bot catalog"""

        print("🚀 Starting scrape and update workflow...")

        # Step 1: Run Scrapy spider
        json_file = self.run_spider(urls, category, auto_categorize)

        if not json_file:
            print("❌ Scraping failed, aborting...")
            return False

        # Step 2: Validate scraped data
        try:
            with open(json_file, 'r', encoding='utf-8') as f:
                scraped_data = json.load(f)

            if not scraped_data:
                print("⚠️  No data scraped, nothing to update")
                return False

            print(f"📊 Found {len(scraped_data)} items to process")

        except Exception as e:
            print(f"❌ Error reading scraped data: {e}")
            return False

        # Step 3: Push to catalog
        success = self.push_to_catalog(json_file)

        # Step 4: Cleanup
        if success and os.path.exists(json_file):
            try:
                os.remove(json_file)
                print("🧹 Cleaned up temporary files")
            except:
                pass

        return success

    def batch_scrape(self, url_batches):
        """Process multiple URL batches with different categories"""

        print(f"📦 Processing {len(url_batches)} URL batches...")

        total_success = 0

        for i, batch in enumerate(url_batches, 1):
            urls = batch.get('urls', [])
            category = batch.get('category', 'general')
            auto_categorize = batch.get('auto_categorize', False)

            print(f"\n📋 Processing batch {i}/{len(url_batches)}")

            urls_string = ','.join(urls)
            success = self.scrape_and_update(urls_string, category, auto_categorize)

            if success:
                total_success += 1
                print(f"✅ Batch {i} completed successfully")
            else:
                print(f"❌ Batch {i} failed")

        print(f"\n🎯 Final Results: {total_success}/{len(url_batches)} batches successful")
        return total_success


def main():
    if len(sys.argv) < 2:
        print("""
🕷️  Scrapy Integration Tool

Usage:
  python scrapy_integration.py <urls> [category] [--auto-categorize]
  python scrapy_integration.py --batch <config_file>

Examples:
  # Single category
  python scrapy_integration.py "https://example.com,https://other.com" technology

  # Auto-categorize
  python scrapy_integration.py "https://news.com" --auto-categorize

  # Batch processing
  python scrapy_integration.py --batch batch_config.json

Batch config format:
[
    {
        "urls": ["https://tech.com", "https://gadgets.com"],
        "category": "technology",
        "auto_categorize": false
    },
    {
        "urls": ["https://news.com"],
        "category": "news",
        "auto_categorize": true
    }
]
        """)
        return

    integration = ScrapyIntegration()

    if sys.argv[1] == '--batch':
        if len(sys.argv) < 3:
            print("❌ Please specify batch config file")
            return

        try:
            with open(sys.argv[2], 'r') as f:
                batches = json.load(f)

            integration.batch_scrape(batches)

        except Exception as e:
            print(f"❌ Error processing batch config: {e}")
            return

    else:
        # Single scrape
        urls = sys.argv[1]
        category = sys.argv[2] if len(sys.argv) > 2 and not sys.argv[2].startswith('--') else 'general'
        auto_categorize = '--auto-categorize' in sys.argv

        success = integration.scrape_and_update(urls, category, auto_categorize)

        if success:
            print("\n🎉 Scraping and catalog update completed successfully!")
        else:
            print("\n💥 Scraping and catalog update failed!")


if __name__ == "__main__":
    main()