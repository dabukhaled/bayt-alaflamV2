// storage-manager.js - نظام إدارة التخزين المحلي المحسّن
// يستخدم IndexedDB للبيانات الكبيرة و localStorage للإعدادات الصغيرة

class StorageManager {
    constructor() {
        this.dbName = 'BaytAlaflam_DB';
        this.dbVersion = 1;
        this.db = null;
        this.isReady = false;
        this.initPromise = this.init();
    }

    // تهيئة قاعدة البيانات
    async init() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.dbName, this.dbVersion);

            request.onerror = () => {
                console.error('فشل فتح IndexedDB:', request.error);
                reject(request.error);
            };

            request.onsuccess = () => {
                this.db = request.result;
                this.isReady = true;
                console.log('✅ IndexedDB جاهز للاستخدام');
                resolve(this.db);
            };

            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                
                // إنشاء مخزن الأفلام
                if (!db.objectStoreNames.contains('movies')) {
                    const moviesStore = db.createObjectStore('movies', { keyPath: 'id' });
                    moviesStore.createIndex('category', 'category', { unique: false });
                    moviesStore.createIndex('site', 'site', { unique: false });
                    moviesStore.createIndex('dateAdded', 'dateAdded', { unique: false });
                    moviesStore.createIndex('title', 'title', { unique: false });
                    console.log('✅ تم إنشاء مخزن الأفلام');
                }

                // إنشاء مخزن البيانات الوصفية (metadata)
                if (!db.objectStoreNames.contains('metadata')) {
                    db.createObjectStore('metadata', { keyPath: 'key' });
                    console.log('✅ تم إنشاء مخزن البيانات الوصفية');
                }

                // إنشاء مخزن الأقسام (categories)
                if (!db.objectStoreNames.contains('categories')) {
                    db.createObjectStore('categories', { keyPath: 'name' });
                    console.log('✅ تم إنشاء مخزن الأقسام');
                }
            };
        });
    }

    // التأكد من جاهزية قاعدة البيانات
    async ensureReady() {
        if (!this.isReady) {
            await this.initPromise;
        }
    }

    // حفظ الأفلام بشكل دفعي (Batch Insert) - أسرع من الحفظ الفردي
    async saveMoviesBatch(movies, onProgress = null) {
        await this.ensureReady();
        
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['movies'], 'readwrite');
            const store = transaction.objectStore('movies');
            
            let processed = 0;
            const total = movies.length;
            
            transaction.oncomplete = () => {
                console.log(`✅ تم حفظ ${total} فيلم في IndexedDB`);
                resolve(total);
            };
            
            transaction.onerror = () => {
                console.error('خطأ في حفظ الأفلام:', transaction.error);
                reject(transaction.error);
            };

            // حفظ الأفلام بشكل دفعي
            movies.forEach((movie, index) => {
                const request = store.put(movie);
                
                request.onsuccess = () => {
                    processed++;
                    if (onProgress && processed % 100 === 0) {
                        onProgress(processed, total);
                    }
                };
            });
        });
    }

    // جلب جميع الأفلام
    async getAllMovies() {
        await this.ensureReady();
        
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['movies'], 'readonly');
            const store = transaction.objectStore('movies');
            const request = store.getAll();
            
            request.onsuccess = () => {
                console.log(`✅ تم جلب ${request.result.length} فيلم من IndexedDB`);
                resolve(request.result);
            };
            
            request.onerror = () => {
                console.error('خطأ في جلب الأفلام:', request.error);
                reject(request.error);
            };
        });
    }

    // جلب الأفلام حسب القسم
    async getMoviesByCategory(category) {
        await this.ensureReady();
        
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['movies'], 'readonly');
            const store = transaction.objectStore('movies');
            const index = store.index('category');
            const request = index.getAll(category);
            
            request.onsuccess = () => {
                resolve(request.result);
            };
            
            request.onerror = () => {
                reject(request.error);
            };
        });
    }

    // حذف فيلم
    async deleteMovie(movieId) {
        await this.ensureReady();
        
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['movies'], 'readwrite');
            const store = transaction.objectStore('movies');
            const request = store.delete(movieId);
            
            request.onsuccess = () => {
                resolve(true);
            };
            
            request.onerror = () => {
                reject(request.error);
            };
        });
    }

    // حذف جميع الأفلام
    async clearAllMovies() {
        await this.ensureReady();
        
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['movies'], 'readwrite');
            const store = transaction.objectStore('movies');
            const request = store.clear();
            
            request.onsuccess = () => {
                console.log('✅ تم حذف جميع الأفلام من IndexedDB');
                resolve(true);
            };
            
            request.onerror = () => {
                reject(request.error);
            };
        });
    }

    // حفظ البيانات الوصفية (metadata)
    async saveMetadata(key, value) {
        await this.ensureReady();
        
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['metadata'], 'readwrite');
            const store = transaction.objectStore('metadata');
            const request = store.put({ key, value, timestamp: Date.now() });
            
            request.onsuccess = () => {
                resolve(true);
            };
            
            request.onerror = () => {
                reject(request.error);
            };
        });
    }

    // جلب البيانات الوصفية
    async getMetadata(key) {
        await this.ensureReady();
        
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['metadata'], 'readonly');
            const store = transaction.objectStore('metadata');
            const request = store.get(key);
            
            request.onsuccess = () => {
                resolve(request.result ? request.result.value : null);
            };
            
            request.onerror = () => {
                reject(request.error);
            };
        });
    }

    // حفظ معلومات القسم
    async saveCategoryInfo(categoryName, info) {
        await this.ensureReady();
        
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['categories'], 'readwrite');
            const store = transaction.objectStore('categories');
            const request = store.put({ 
                name: categoryName, 
                ...info,
                lastUpdated: Date.now() 
            });
            
            request.onsuccess = () => {
                resolve(true);
            };
            
            request.onerror = () => {
                reject(request.error);
            };
        });
    }

    // جلب معلومات القسم
    async getCategoryInfo(categoryName) {
        await this.ensureReady();
        
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['categories'], 'readonly');
            const store = transaction.objectStore('categories');
            const request = store.get(categoryName);
            
            request.onsuccess = () => {
                resolve(request.result || null);
            };
            
            request.onerror = () => {
                reject(request.error);
            };
        });
    }

    // عد الأفلام
    async getMoviesCount() {
        await this.ensureReady();
        
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['movies'], 'readonly');
            const store = transaction.objectStore('movies');
            const request = store.count();
            
            request.onsuccess = () => {
                resolve(request.result);
            };
            
            request.onerror = () => {
                reject(request.error);
            };
        });
    }

    // التحقق من وجود بيانات محفوظة
    async hasStoredData() {
        const count = await this.getMoviesCount();
        return count > 0;
    }

    // حفظ الإعدادات في localStorage (صغيرة الحجم)
    saveSettings(settings) {
        try {
            localStorage.setItem('app_settings', JSON.stringify(settings));
            return true;
        } catch (error) {
            console.error('خطأ في حفظ الإعدادات:', error);
            return false;
        }
    }

    // جلب الإعدادات من localStorage
    getSettings() {
        try {
            const settings = localStorage.getItem('app_settings');
            return settings ? JSON.parse(settings) : null;
        } catch (error) {
            console.error('خطأ في جلب الإعدادات:', error);
            return null;
        }
    }
}

// إنشاء نسخة واحدة من StorageManager (Singleton)
const storageManager = new StorageManager();

