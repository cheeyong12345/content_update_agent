#!/usr/bin/env python3

import scrapy
import json
from urllib.parse import urljoin, urlparse
import re

class ProductSpider(scrapy.Spider):
    name = 'product_spider'

    def __init__(self, start_urls=None, category=None, *args, **kwargs):
        super(ProductSpider, self).__init__(*args, **kwargs)
        self.start_urls = start_urls.split(',') if start_urls else []
        self.category = category or 'general'
        self.extracted_links = []

    def parse(self, response):
        """Main parsing method to extract product links"""

        # Extract all links from the page
        links = response.css('a::attr(href)').getall()

        # Clean and filter links
        product_links = []
        for link in links:
            full_url = urljoin(response.url, link)

            # Filter for product-like URLs
            if self.is_product_link(full_url):
                product_links.append(full_url)

        # Remove duplicates
        unique_links = list(set(product_links))

        self.logger.info(f'Found {len(unique_links)} potential product links')

        # Process each link
        for link in unique_links:
            yield scrapy.Request(
                url=link,
                callback=self.parse_product,
                meta={'category': self.category}
            )

    def parse_product(self, response):
        """Extract product information from individual pages"""

        # Extract title
        title = self.extract_title(response)

        # Extract description
        description = self.extract_description(response)

        # Extract content
        content = self.extract_content(response)

        # Skip if no meaningful content found
        if not title and not content:
            return

        yield {
            'url': response.url,
            'title': title or 'No Title',
            'description': description or '',
            'content': content or '',
            'category': response.meta.get('category', 'general'),
            'scraped_at': scrapy.utils.misc.create_datetime().isoformat()
        }

    def is_product_link(self, url):
        """Determine if a URL likely contains product information"""

        # Skip common non-product URLs
        skip_patterns = [
            r'/search[/?]',
            r'/login[/?]',
            r'/register[/?]',
            r'/contact[/?]',
            r'/about[/?]',
            r'/terms[/?]',
            r'/privacy[/?]',
            r'/cart[/?]',
            r'/checkout[/?]',
            r'\.pdf$',
            r'\.jpg$',
            r'\.png$',
            r'\.gif$',
            r'\.css$',
            r'\.js$',
            r'mailto:',
            r'tel:',
            r'#'
        ]

        for pattern in skip_patterns:
            if re.search(pattern, url, re.IGNORECASE):
                return False

        # Look for product-like patterns
        product_patterns = [
            r'/product[s]?/',
            r'/item[s]?/',
            r'/p/',
            r'/detail[s]?/',
            r'/view/',
            r'/show/',
            r'/news/',
            r'/article[s]?/',
            r'/post[s]?/',
            r'/blog/',
            r'/announcement[s]?/',
            r'/release[s]?/',
            r'/update[s]?/'
        ]

        for pattern in product_patterns:
            if re.search(pattern, url, re.IGNORECASE):
                return True

        return False

    def extract_title(self, response):
        """Extract page title"""

        # Try multiple selectors for title
        title_selectors = [
            'h1::text',
            'title::text',
            '.product-title::text',
            '.post-title::text',
            '.article-title::text',
            '[class*="title"]::text'
        ]

        for selector in title_selectors:
            title = response.css(selector).get()
            if title:
                return title.strip()

        return None

    def extract_description(self, response):
        """Extract page description or summary"""

        # Try meta description first
        meta_desc = response.css('meta[name="description"]::attr(content)').get()
        if meta_desc:
            return meta_desc.strip()

        # Try other description selectors
        desc_selectors = [
            '.product-description::text',
            '.summary::text',
            '.excerpt::text',
            '.intro::text',
            'p:first-of-type::text'
        ]

        for selector in desc_selectors:
            desc = response.css(selector).get()
            if desc and len(desc.strip()) > 50:
                return desc.strip()[:200] + '...' if len(desc) > 200 else desc.strip()

        return None

    def extract_content(self, response):
        """Extract main content from the page"""

        # Try multiple content selectors
        content_selectors = [
            'article',
            '.content',
            '.post-content',
            '.product-content',
            '.main-content',
            'main',
            '.entry-content'
        ]

        content_text = ''

        for selector in content_selectors:
            content_elem = response.css(selector).get()
            if content_elem:
                # Extract text from HTML
                text_content = response.css(f'{selector} ::text').getall()
                content_text = ' '.join([text.strip() for text in text_content if text.strip()])

                if len(content_text) > 100:  # Minimum content length
                    break

        # If no specific content area found, try body
        if not content_text:
            body_text = response.css('body ::text').getall()
            content_text = ' '.join([text.strip() for text in body_text if text.strip()])

        # Clean up content
        if content_text:
            # Remove extra whitespace
            content_text = re.sub(r'\s+', ' ', content_text)
            # Limit length
            if len(content_text) > 4000:
                content_text = content_text[:4000] + '...'

        return content_text or None


class CategorySpider(ProductSpider):
    """Spider that categorizes content automatically"""

    name = 'category_spider'

    def parse_product(self, response):
        """Extract product with automatic categorization"""

        # Get basic product info
        product = dict(super().parse_product(response).__next__())

        # Auto-detect category based on content
        detected_category = self.detect_category(
            product.get('title', ''),
            product.get('content', ''),
            response.url
        )

        product['category'] = detected_category
        product['auto_categorized'] = True

        yield product

    def detect_category(self, title, content, url):
        """Auto-detect category based on content analysis"""

        text = f"{title} {content} {url}".lower()

        # Category keywords mapping
        categories = {
            'technology': ['tech', 'software', 'app', 'ai', 'machine learning', 'api', 'code', 'programming'],
            'product': ['product', 'launch', 'release', 'feature', 'tool', 'service', 'platform'],
            'news': ['news', 'breaking', 'report', 'update', 'announcement', 'press'],
            'business': ['business', 'startup', 'company', 'market', 'industry', 'corporate'],
            'marketing': ['marketing', 'campaign', 'promo', 'advertisement', 'brand', 'social media'],
            'finance': ['finance', 'investment', 'funding', 'money', 'price', 'cost', 'revenue']
        }

        # Score each category
        category_scores = {}
        for category, keywords in categories.items():
            score = sum(1 for keyword in keywords if keyword in text)
            if score > 0:
                category_scores[category] = score

        # Return category with highest score, or 'general' if none found
        if category_scores:
            return max(category_scores.items(), key=lambda x: x[1])[0]

        return 'general'


# Usage examples and configuration
SPIDER_SETTINGS = {
    'USER_AGENT': 'ProductBot (+http://www.yourdomain.com)',
    'ROBOTSTXT_OBEY': True,
    'CONCURRENT_REQUESTS': 16,
    'CONCURRENT_REQUESTS_PER_DOMAIN': 8,
    'DOWNLOAD_DELAY': 1,  # Be respectful to servers
    'RANDOMIZE_DOWNLOAD_DELAY': 0.5,
    'AUTOTHROTTLE_ENABLED': True,
    'AUTOTHROTTLE_START_DELAY': 1,
    'AUTOTHROTTLE_MAX_DELAY': 60,
    'FEEDS': {
        'products.json': {
            'format': 'json',
            'overwrite': True,
        },
    },
}

if __name__ == "__main__":
    import sys
    from scrapy.crawler import CrawlerProcess

    if len(sys.argv) < 2:
        print("Usage: python scrapy_spider.py <urls> [category]")
        print("Example: python scrapy_spider.py 'https://example.com,https://other.com' technology")
        sys.exit(1)

    urls = sys.argv[1]
    category = sys.argv[2] if len(sys.argv) > 2 else 'general'

    process = CrawlerProcess(SPIDER_SETTINGS)
    process.crawl(ProductSpider, start_urls=urls, category=category)
    process.start()