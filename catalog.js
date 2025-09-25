#!/usr/bin/env node

/**
 * Content Catalog Manager
 * Updates product catalog in SQLite database for telegram bot
 */

const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

class CatalogManager {
    constructor() {
        this.dbPath = path.join(__dirname, '../telegram_bot/data/bot_manager.db');
        this.setupDatabase();
    }

    setupDatabase() {
        // Ensure the database directory exists
        const dbDir = path.dirname(this.dbPath);
        if (!fs.existsSync(dbDir)) {
            fs.mkdirSync(dbDir, { recursive: true });
        }

        this.db = new sqlite3.Database(this.dbPath);

        // Create product catalog table if it doesn't exist
        this.db.run(`
            CREATE TABLE IF NOT EXISTS product_catalog (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                description TEXT,
                content TEXT,
                url TEXT UNIQUE,
                category TEXT DEFAULT 'general',
                tags TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                active INTEGER DEFAULT 1
            )
        `);

        // Create index for faster searches
        this.db.run(`CREATE INDEX IF NOT EXISTS idx_catalog_url ON product_catalog(url)`);
        this.db.run(`CREATE INDEX IF NOT EXISTS idx_catalog_category ON product_catalog(category)`);
        this.db.run(`CREATE INDEX IF NOT EXISTS idx_catalog_active ON product_catalog(active)`);
    }

    async addProduct(productData) {
        return new Promise((resolve, reject) => {
            const { title, description, content, url, category = 'general', tags = '' } = productData;

            const sql = `
                INSERT OR REPLACE INTO product_catalog
                (title, description, content, url, category, tags, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            `;

            this.db.run(sql, [title, description, content, url, category, tags], function(err) {
                if (err) {
                    reject(err);
                } else {
                    resolve({ id: this.lastID, changes: this.changes });
                }
            });
        });
    }

    async updateProduct(url, updates) {
        return new Promise((resolve, reject) => {
            const fields = [];
            const values = [];

            Object.entries(updates).forEach(([key, value]) => {
                if (['title', 'description', 'content', 'category', 'tags', 'active'].includes(key)) {
                    fields.push(`${key} = ?`);
                    values.push(value);
                }
            });

            if (fields.length === 0) {
                resolve({ changes: 0 });
                return;
            }

            fields.push('updated_at = CURRENT_TIMESTAMP');
            values.push(url);

            const sql = `UPDATE product_catalog SET ${fields.join(', ')} WHERE url = ?`;

            this.db.run(sql, values, function(err) {
                if (err) {
                    reject(err);
                } else {
                    resolve({ changes: this.changes });
                }
            });
        });
    }

    async getProducts(options = {}) {
        return new Promise((resolve, reject) => {
            const { category, active = 1, limit = 50, offset = 0 } = options;

            let sql = 'SELECT * FROM product_catalog WHERE active = ?';
            let params = [active];

            if (category) {
                sql += ' AND category = ?';
                params.push(category);
            }

            sql += ' ORDER BY updated_at DESC LIMIT ? OFFSET ?';
            params.push(limit, offset);

            this.db.all(sql, params, (err, rows) => {
                if (err) {
                    reject(err);
                } else {
                    resolve(rows);
                }
            });
        });
    }

    async getProductByUrl(url) {
        return new Promise((resolve, reject) => {
            this.db.get(
                'SELECT * FROM product_catalog WHERE url = ?',
                [url],
                (err, row) => {
                    if (err) {
                        reject(err);
                    } else {
                        resolve(row);
                    }
                }
            );
        });
    }

    async getCategories() {
        return new Promise((resolve, reject) => {
            this.db.all(
                'SELECT category, COUNT(*) as count FROM product_catalog WHERE active = 1 GROUP BY category ORDER BY count DESC',
                (err, rows) => {
                    if (err) {
                        reject(err);
                    } else {
                        resolve(rows);
                    }
                }
            );
        });
    }

    async searchProducts(query) {
        return new Promise((resolve, reject) => {
            const searchTerm = `%${query}%`;

            this.db.all(`
                SELECT * FROM product_catalog
                WHERE active = 1 AND (
                    title LIKE ? OR
                    description LIKE ? OR
                    tags LIKE ? OR
                    content LIKE ?
                )
                ORDER BY
                    CASE
                        WHEN title LIKE ? THEN 1
                        WHEN description LIKE ? THEN 2
                        WHEN tags LIKE ? THEN 3
                        ELSE 4
                    END,
                    updated_at DESC
                LIMIT 20
            `, [searchTerm, searchTerm, searchTerm, searchTerm, searchTerm, searchTerm, searchTerm], (err, rows) => {
                if (err) {
                    reject(err);
                } else {
                    resolve(rows);
                }
            });
        });
    }

    async deleteProduct(url) {
        return new Promise((resolve, reject) => {
            this.db.run(
                'UPDATE product_catalog SET active = 0 WHERE url = ?',
                [url],
                function(err) {
                    if (err) {
                        reject(err);
                    } else {
                        resolve({ changes: this.changes });
                    }
                }
            );
        });
    }

    async getStats() {
        return new Promise((resolve, reject) => {
            this.db.get(`
                SELECT
                    COUNT(*) as total_products,
                    COUNT(CASE WHEN active = 1 THEN 1 END) as active_products,
                    COUNT(DISTINCT category) as categories,
                    MAX(updated_at) as last_update
                FROM product_catalog
            `, (err, row) => {
                if (err) {
                    reject(err);
                } else {
                    resolve(row);
                }
            });
        });
    }

    close() {
        return new Promise((resolve) => {
            this.db.close((err) => {
                if (err) {
                    console.error('Error closing database:', err);
                }
                resolve();
            });
        });
    }
}

module.exports = CatalogManager;