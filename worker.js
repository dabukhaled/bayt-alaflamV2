// worker.js - محسّن للتخزين المحلي

const ALL_CATEGORIES = [
    'old_arabic', 'new_arabic', 'series', 'foreign1', 'foreign2', 'foreign3',
    'franchises', 'indian', 'asian', 'horror', 'stars', 'various', 'sites',
    'selected1', 'selected2', 'favorites1', 'favorites2',
    'r1', 'r2', 's1', 's2', 'x1', 'xsites',
    'selected_r', 'selected_s', 'selected_x', 'thursday_night'
];

self.onmessage = async function(e) {
    const { command, payload } = e.data;

    switch (command) {
        case 'initial-load':
            await handleInitialLoad(payload);
            break;
        case 'full-sync':
            await handleFullSync();
            break;
        case 'load-category':
            await handleLoadCategory(payload);
            break;
        case 'save-to-storage':
            // حفظ البيانات في التخزين المحلي
            await handleSaveToStorage(payload);
            break;
        default:
            self.postMessage({ type: 'error', payload: `Unknown command: ${command}` });
    }
};

async function handleInitialLoad(payload = {}) {
    try {
        const hasFullSyncData = payload && payload.hasFullSyncData;
        const forceRefresh = payload && payload.forceRefresh;
        console.log(`handleInitialLoad - hasFullSyncData: ${hasFullSyncData}, forceRefresh: ${forceRefresh}`);

        // 1. Fetch manifest for total counts
        self.postMessage({ type: 'progress', payload: { progress: 5, text: 'جاري تحميل بيان البيانات...' } });
        const manifestResponse = await fetch('database_chunks/manifest.json', { cache: "no-store" }).catch(() => null);
        if (manifestResponse && manifestResponse.ok) {
            const manifest = await manifestResponse.json();
            self.postMessage({ type: 'manifest', payload: manifest });
            // حفظ manifest في التخزين المحلي
            self.postMessage({ type: 'save-manifest', payload: manifest });
        } else {
            console.warn('manifest.json not found. Total counts will be unavailable.');
        }

        // 2. Try to fetch app_database1.json from the chunks folder.
        self.postMessage({ type: 'progress', payload: { progress: 15, text: 'جاري تحميل البيانات الأولية...' } });
        let response = await fetch('database_chunks/app_database1.json', { cache: "no-store" }).catch(() => null);

        // 3. If that fails, try to fetch the main app_database.json from the root.
        if (!response || !response.ok) {
            self.postMessage({ type: 'progress', payload: { progress: 25, text: 'الملف الأولي غير موجود، جاري البحث عن قاعدة البيانات الرئيسية...' } });
            response = await fetch('app_database.json', { cache: "no-store" }).catch(() => null);
        }

        // 4. If both fail, send a clear error message.
        if (!response || !response.ok) {
            self.postMessage({ type: 'error', payload: 'فشل تحميل أي ملف بيانات. لا يمكن بدء التطبيق.' });
            return;
        }

        // 5. If successful, process the data in chunks to prevent browser freeze
        self.postMessage({ type: 'progress', payload: { progress: 50, text: 'تم العثور على البيانات، جاري المعالجة...' } });
        const data = await response.json();
        const movies = data.movies_info || data.movies || [];

        if (data.settings) {
            self.postMessage({ type: 'settings', payload: data.settings });
        }

        // تقسيم البيانات إلى دفعات لمنع تجميد المتصفح
        const CHUNK_SIZE = 500; // عدد الأفلام في كل دفعة
        const DELAY_BETWEEN_CHUNKS = 2000; // تأخير ثانيتين بين كل دفعة
        const totalChunks = Math.ceil(movies.length / CHUNK_SIZE);

        console.log(`📦 Splitting ${movies.length} movies into ${totalChunks} chunks of ${CHUNK_SIZE} each`);

        for (let i = 0; i < totalChunks; i++) {
            const start = i * CHUNK_SIZE;
            const end = Math.min(start + CHUNK_SIZE, movies.length);
            const chunk = movies.slice(start, end);

            // إرسال الدفعة الحالية
            self.postMessage({
                type: 'data',
                payload: {
                    movies: chunk,
                    isInitial: true,
                    hasFullSyncData,
                    saveToStorage: true,
                    chunkInfo: {
                        current: i + 1,
                        total: totalChunks,
                        moviesInChunk: chunk.length,
                        totalMovies: movies.length
                    }
                }
            });

            // تحديث شريط التقدم
            const progress = 50 + Math.round(((i + 1) / totalChunks) * 50);
            self.postMessage({
                type: 'progress',
                payload: {
                    progress,
                    text: `جاري تحميل الدفعة ${i + 1} من ${totalChunks}... (${end}/${movies.length} فيلم)`,
                    chunkInfo: {
                        current: i + 1,
                        total: totalChunks
                    }
                }
            });

            // تأخير بين الدفعات (ما عدا الدفعة الأخيرة)
            if (i < totalChunks - 1) {
                console.log(`⏳ Waiting ${DELAY_BETWEEN_CHUNKS}ms before next chunk...`);
                await new Promise(resolve => setTimeout(resolve, DELAY_BETWEEN_CHUNKS));
            }
        }

        self.postMessage({ type: 'progress', payload: { progress: 100, text: 'اكتمل تحميل جميع البيانات!' } });
        self.postMessage({ type: 'done' });

    } catch (error) {
        self.postMessage({ type: 'error', payload: `Initial load failed: ${error.message}` });
    }
}

async function handleFullSync() {
    try {
        // Signal that full sync is starting
        self.postMessage({ type: 'fullSyncStart' });
        self.postMessage({ type: 'progress', payload: { progress: 0, text: 'بدء المزامنة الكاملة...' } });

        let totalFetched = 0;
        let allMovies = [];
        const DELAY_BETWEEN_CATEGORIES = 2000; // تأخير ثانيتين بين كل قسم

        for (let i = 0; i < ALL_CATEGORIES.length; i++) {
            const category = ALL_CATEGORIES[i];
            try {
                const response = await fetch(`database_chunks/${category}.json`, { cache: "no-store" });
                if (response.ok) {
                    const data = await response.json();
                    const movies = data.movies_info || [];

                    // إرسال البيانات للتطبيق الرئيسي مع علامة الحفظ
                    self.postMessage({
                        type: 'data',
                        payload: {
                            movies,
                            isInitial: false,
                            category: category,
                            saveToStorage: true // حفظ في التخزين المحلي
                        }
                    });

                    allMovies = allMovies.concat(movies);
                    totalFetched++;
                }
            } catch (error) {
                console.warn(`Could not fetch data for category: ${category}`, error);
            }

            const progress = Math.round(((i + 1) / ALL_CATEGORIES.length) * 100);
            self.postMessage({ type: 'progress', payload: { progress, text: `جاري مزامنة قسم ${category}... (${totalFetched}/${ALL_CATEGORIES.length})` } });

            // تأخير ثانيتين بين كل قسم لمنع التجميد وإعطاء الفرصة للتخزين والعرض
            if (i < ALL_CATEGORIES.length - 1) {
                console.log(`⏳ Waiting ${DELAY_BETWEEN_CATEGORIES}ms before next category...`);
                await new Promise(resolve => setTimeout(resolve, DELAY_BETWEEN_CATEGORIES));
            }
        }

        self.postMessage({ type: 'progress', payload: { progress: 100, text: `اكتملت المزامنة! تم جلب بيانات ${totalFetched} قسم.` } });

        // Signal that full sync is completed
        self.postMessage({ type: 'fullSyncComplete', payload: { totalMovies: allMovies.length, totalCategories: totalFetched } });
        self.postMessage({ type: 'done' });

    } catch (error) {
        self.postMessage({ type: 'error', payload: `Full sync failed: ${error.message}` });
    }
}

async function handleLoadCategory(category) {
    if (!category) {
        self.postMessage({ type: 'error', payload: 'Category name not provided for load-category command.' });
        return;
    }

    try {
        self.postMessage({ type: 'progress', payload: { progress: 0, text: `جاري تحميل قسم ${category}...` } });
        const response = await fetch(`database_chunks/${category}.json`, { cache: "no-store" });

        if (response.ok) {
            const data = await response.json();
            const movies = data.movies_info || [];

            // إرسال البيانات مع علامة الحفظ
            self.postMessage({
                type: 'data',
                payload: {
                    movies,
                    isInitial: false,
                    category: category,
                    saveToStorage: true
                }
            });

            self.postMessage({ type: 'progress', payload: { progress: 100, text: `اكتمل تحميل قسم ${category}.` } });
        } else {
            self.postMessage({ type: 'error', payload: `Could not fetch data for category: ${category}` });
        }

        self.postMessage({ type: 'done' });

    } catch (error) {
        self.postMessage({ type: 'error', payload: `Failed to load category ${category}: ${error.message}` });
    }
}

// دالة مساعدة لحفظ البيانات في التخزين المحلي
async function handleSaveToStorage(payload) {
    try {
        // هذه الدالة يمكن استخدامها لاحقاً إذا احتجنا لحفظ بيانات إضافية
        self.postMessage({ type: 'storage-saved', payload: { success: true } });
    } catch (error) {
        self.postMessage({ type: 'error', payload: `Failed to save to storage: ${error.message}` });
    }
}
