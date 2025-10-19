// worker.js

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
            await handleInitialLoad();
            break;
        case 'full-sync':
            await handleFullSync();
            break;
        case 'load-category':
            await handleLoadCategory(payload);
            break;
        default:
            self.postMessage({ type: 'error', payload: `Unknown command: ${command}` });
    }
};

async function handleInitialLoad() {
    try {
        // 1. Fetch manifest for total counts
        self.postMessage({ type: 'progress', payload: { progress: 5, text: 'جاري تحميل بيان البيانات...' } });
        const manifestResponse = await fetch('database_chunks/manifest.json', { cache: "no-store" }).catch(() => null);
        if (manifestResponse && manifestResponse.ok) {
            const manifest = await manifestResponse.json();
            self.postMessage({ type: 'manifest', payload: manifest });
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

        // 5. If successful, process the data.
        self.postMessage({ type: 'progress', payload: { progress: 50, text: 'تم العثور على البيانات، جاري المعالجة...' } });
        const data = await response.json();
        const movies = data.movies_info || data.movies || [];
        
        if (data.settings) {
            self.postMessage({ type: 'settings', payload: data.settings });
        }
        
        self.postMessage({ type: 'data', payload: { movies, isInitial: true } });
        self.postMessage({ type: 'progress', payload: { progress: 100, text: 'اكتمل تحميل البيانات الأولية!' } });
        self.postMessage({ type: 'done' });

    } catch (error) {
        self.postMessage({ type: 'error', payload: `Initial load failed: ${error.message}` });
    }
}

async function handleFullSync() {
    try {
        self.postMessage({ type: 'progress', payload: { progress: 0, text: 'بدء المزامنة الكاملة...' } });
        
        let totalFetched = 0;
        for (let i = 0; i < ALL_CATEGORIES.length; i++) {
            const category = ALL_CATEGORIES[i];
            try {
                const response = await fetch(`database_chunks/${category}.json`, { cache: "no-store" });
                if (response.ok) {
                    const data = await response.json();
                    const movies = data.movies_info || [];
                    self.postMessage({ type: 'data', payload: { movies, isInitial: false } });
                    totalFetched++;
                }
            } catch (error) {
                console.warn(`Could not fetch data for category: ${category}`, error);
            }
            
            const progress = Math.round(((i + 1) / ALL_CATEGORIES.length) * 100);
            self.postMessage({ type: 'progress', payload: { progress, text: `جاري مزامنة قسم ${category}...` } });
            await new Promise(resolve => setTimeout(resolve, 50)); // Prevent freezing
        }

        self.postMessage({ type: 'progress', payload: { progress: 100, text: `اكتملت المزامنة! تم جلب بيانات ${totalFetched} قسم.` } });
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
            self.postMessage({ type: 'data', payload: { movies, isInitial: false } });
            self.postMessage({ type: 'progress', payload: { progress: 100, text: `اكتمل تحميل قسم ${category}.` } });
        } else {
            self.postMessage({ type: 'error', payload: `Could not fetch data for category: ${category}` });
        }
        
        self.postMessage({ type: 'done' });

    } catch (error) {
        self.postMessage({ type: 'error', payload: `Failed to load category ${category}: ${error.message}` });
    }
}
