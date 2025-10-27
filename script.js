// Global State & Initialization
const privateCategories = ['r1', 'r2', 's1', 's2', 'x1', 'xsites', 'selected_r', 'selected_s', 'selected_x', 'thursday_night'];
let appData = {
    movies: [],
    settings: {
        fullPassword: '5555',
        familyPassword: '565999',
        loginPageEnabled: true,
        familyMode: false
    },
    categoryTotalCounts: {}, // To store total counts from manifest.json
    currentSection: 'all', // Default section is all movies
    currentPage: 1,
    cocktailMode: false, // Flag to indicate if we're in cocktail display mode
    itemsPerPage: 100,
    zoomLevel: 100,
    accessMode: 'guest',
    isSearchMode: false, // Flag to indicate if we're in search mode
    searchResults: [], // To store search results
    currentSearchQuery: '', // To store the current search query
    allowedSections: [], // Sections allowed to display in 'all' section
    blockedSites: [] // Sites blocked from displaying in 'all' section
};
let isInitialized = false;
let dataWorker;
let cachedMovies = []; // To hold the full movie list from cache on startup
let storageManagerInstance = null; // نسخة من StorageManager
let configManagerInstance = null; // نسخة من ConfigManager

// Attach primary event listeners on DOMContentLoaded
document.addEventListener('DOMContentLoaded', async () => {
    console.log("=== DOMContentLoaded START ===");
    console.log("DOM fully loaded. Attaching events.");

    console.log("Step -1: Initializing ConfigManager...");
    configManagerInstance = configManager; // استخدام النسخة العامة
    await configManagerInstance.loadConfigFromFile();
    console.log("Step -1 Complete: ConfigManager ready");

    console.log("Step 0: Initializing StorageManager...");
    storageManagerInstance = new StorageManager();
    await storageManagerInstance.ensureReady();
    console.log("Step 0 Complete: StorageManager ready");

    console.log("Step 0.5: Applying config to appData...");
    applyConfigToAppData();
    console.log("Step 0.5 Complete: Config applied");

    console.log("Step 1: Loading data from IndexedDB...");
    const hasFreshData = await loadDataFromIndexedDB(); // تحميل من IndexedDB بدلاً من localStorage
    console.log("Step 1 Result: hasFreshData =", hasFreshData);

    console.log("Step 2: Setting up worker listener...");
    setupWorkerListener();
    console.log("Step 2 Complete");

    // Always initialize the app if we have any data
    console.log("Step 3: Calling checkAutoLogin...");
    await checkAutoLogin();
    console.log("Step 3 Complete: checkAutoLogin finished");

    // If no IndexedDB data, fetch immediately. Otherwise, delay by 3 seconds
    if (!hasFreshData) {
        console.log("Step 4: No IndexedDB data - fetching immediately from source file...");
        const hasFullSyncData = await storageManagerInstance.getMetadata('full_sync_completed') === true;
        dataWorker.postMessage({ command: 'initial-load', payload: { hasFullSyncData } });
        console.log("Step 4 Complete: Initial load started immediately");
    } else {
        console.log("Step 4: IndexedDB data exists - scheduling update check after 3 seconds...");
        setTimeout(async () => {
            console.log("⏰ 3 seconds passed - Starting update check from source file.");
            const hasFullSyncData = await storageManagerInstance.getMetadata('full_sync_completed') === true;
            dataWorker.postMessage({ command: 'initial-load', payload: { hasFullSyncData } });
        }, 3000); // 3 seconds delay (أسرع من قبل)
        console.log("Step 4 Complete: setTimeout scheduled");
    }

    console.log("Step 5: Setting up UI event listeners...");
    setupDragAndDrop();
    setupSearchSuggestions();
    setupHeaderScrollBehavior();
    setupZoomToggle();

    const loadMoreBtn = document.getElementById('loadMoreBtn');
    if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', loadMoreResults);
    }

    const fetchDataBtn = document.querySelector('.header-actions button[title="جلب البيانات"]');
    if(fetchDataBtn) {
        fetchDataBtn.setAttribute('onclick', 'syncAllData()');
    }
    console.log("Step 5 Complete");
    console.log("=== DOMContentLoaded END ===");
});

// --- Config Management ---

/**
 * تطبيق الإعدادات من config.json على appData
 */
function applyConfigToAppData() {
    if (!configManagerInstance || !configManagerInstance.isLoaded()) {
        console.warn('⚠️ ConfigManager not loaded yet');
        return;
    }

    const config = configManagerInstance.getAllConfig();

    // تطبيق الإعدادات الأساسية
    if (config.settings) {
        appData.settings = { ...appData.settings, ...config.settings };
    }

    // تطبيق التفضيلات
    if (config.preferences) {
        appData.zoomLevel = config.preferences.zoomLevel || 100;
        appData.itemsPerPage = config.preferences.itemsPerPage || 100;
        appData.currentSection = config.preferences.defaultSection || 'all';
        appData.cocktailMode = config.preferences.cocktailMode !== undefined ? config.preferences.cocktailMode : false;
    }

    // تطبيق الأقسام المسموحة
    if (config.allowedSections && config.allowedSections.length > 0) {
        appData.allowedSections = config.allowedSections;
    }

    // تطبيق المواقع المحظورة
    if (config.blockedSites) {
        appData.blockedSites = config.blockedSites;
    }

    console.log('✅ Config applied to appData');
    console.log('📋 Settings:', appData.settings);
    console.log('📋 Preferences:', { zoomLevel: appData.zoomLevel, itemsPerPage: appData.itemsPerPage });
}

/**
 * حفظ الإعدادات الحالية في ConfigManager
 */
function saveCurrentConfig() {
    if (!configManagerInstance) {
        console.warn('⚠️ ConfigManager not initialized');
        return false;
    }

    const config = {
        settings: appData.settings,
        preferences: {
            zoomLevel: appData.zoomLevel,
            itemsPerPage: appData.itemsPerPage,
            defaultSection: appData.currentSection,
            cocktailMode: appData.cocktailMode,
            defaultSortBy: document.getElementById('sortBy')?.value || 'cocktail'
        },
        allowedSections: appData.allowedSections,
        blockedSites: appData.blockedSites,
        display: configManagerInstance.getSetting('display', {}),
        advanced: configManagerInstance.getSetting('advanced', {})
    };

    configManagerInstance.updateAllConfig(config);
    console.log('✅ Current config saved to ConfigManager');
    return true;
}

// --- Core Application Flow ---

async function checkAutoLogin() {
    console.log("=== checkAutoLogin START ===");
    let savedLogin = localStorage.getItem('app_login');
    const savedFamilyMode = localStorage.getItem('app_family_mode');

    console.log('checkAutoLogin - savedFamilyMode:', savedFamilyMode);
    console.log('checkAutoLogin - appData.movies.length:', appData.movies.length);
    console.log('checkAutoLogin - appData.settings.familyMode before:', appData.settings.familyMode);

    // Check for family mode setting even if login data is not present
    if (savedFamilyMode === 'true') {
        appData.settings.familyMode = true;
        // Set access mode to family if family mode is enabled
        appData.accessMode = 'family';
        // Update login data if needed
        if (!savedLogin || JSON.parse(savedLogin).accessMode !== 'family') {
            localStorage.setItem('app_login', JSON.stringify({ accessMode: 'family' }));
            savedLogin = localStorage.getItem('app_login'); // Re-read the value
        }
    } else if (savedFamilyMode === 'false') {
        appData.settings.familyMode = false;
        appData.accessMode = 'full';
    }

    if (savedLogin) {
        try {
            const loginData = JSON.parse(savedLogin);
            appData.accessMode = loginData.accessMode;
            if (appData.accessMode === 'family') {
                appData.settings.familyMode = true;
            } else {
                appData.settings.familyMode = false;
            }

            console.log('✅ checkAutoLogin - Found saved login, initializing app immediately');
            console.log('checkAutoLogin - appData.settings.familyMode after:', appData.settings.familyMode);

            // User has saved login - app is already visible from early check script
            // Just initialize the application
            await initializeApplication();
        } catch (e) {
            console.error("❌ Corrupted auto-login data.", e);
            localStorage.removeItem('app_login');
            // Show login page since auto-login failed
            document.getElementById('loginPage').classList.remove('hidden');
            document.getElementById('mainApp').classList.add('hidden');
        }
    } else if (!appData.settings.loginPageEnabled) {
        console.log('✅ checkAutoLogin - Login page disabled, initializing app');
        appData.accessMode = 'full';
        appData.settings.familyMode = false;
        await initializeApplication();
    } else {
        // No saved login and login page is enabled - show login page
        console.log('⏳ checkAutoLogin - No saved login, showing login page');
        document.getElementById('loginPage').classList.remove('hidden');
        document.getElementById('mainApp').classList.add('hidden');
    }
    console.log("=== checkAutoLogin END ===");
}

async function checkPassword() {
    const password = document.getElementById('passwordInput').value;
    let loggedIn = false;

    if (password === appData.settings.fullPassword) {
        appData.accessMode = 'full';
        appData.settings.familyMode = false;
        localStorage.setItem('app_login', JSON.stringify({ accessMode: 'full' }));
        localStorage.setItem('app_family_mode', 'false');
        loggedIn = true;
    } else if (password === appData.settings.familyPassword) {
        appData.accessMode = 'family';
        appData.settings.familyMode = true;
        localStorage.setItem('app_login', JSON.stringify({ accessMode: 'family' }));
        localStorage.setItem('app_family_mode', 'true');
        loggedIn = true;
    }

    if (loggedIn) {
        await initializeApplication();
    } else {
        alert('كلمة المرور غير صحيحة');
    }
}

async function initializeApplication() {
    console.log("=== initializeApplication START ===");
    console.log("appData.movies.length:", appData.movies.length);
    isInitialized = false; // Reset initialization flag

    document.getElementById('loginPage').classList.add('hidden');
    document.getElementById('mainApp').classList.remove('hidden');

    const switchButton = document.getElementById('modeSwitchButton');

    const familyModeBtn = document.getElementById('familyModeBtn');

    if (appData.settings.familyMode) {
        document.body.classList.add('family-mode');
        hidePrivateSections();
        localStorage.setItem('app_family_mode', 'true');
        if (JSON.parse(localStorage.getItem('app_login') || '{}').accessMode !== 'family') {
            localStorage.setItem('app_login', JSON.stringify({ accessMode: 'family' }));
        }
        const titleElement = document.querySelector('.app-title');
        if (titleElement) {
            titleElement.style.background = 'none';
            titleElement.style.webkitTextFillColor = 'green';
            titleElement.style.color = 'green';
            titleElement.textContent = '🎬 بيت الافلامV3';
        }
        if (switchButton) {
            switchButton.textContent = 'تسجيل الدخول إلى الوضع الكامل';
        }
        if (familyModeBtn) {
            familyModeBtn.classList.add('hidden');
        }
    } else {
        document.body.classList.remove('family-mode');
        showPrivateSections();
        localStorage.setItem('app_family_mode', 'false');
        if (JSON.parse(localStorage.getItem('app_login') || '{}').accessMode !== 'full') {
            localStorage.setItem('app_login', JSON.stringify({ accessMode: 'full' }));
        }
        const titleElement = document.querySelector('.app-title');
        if (titleElement) {
            titleElement.style.background = 'none';
            titleElement.style.webkitTextFillColor = 'red';
            titleElement.style.color = 'red';
            titleElement.textContent = '🎬 بيت الافلامV3';
        }
        if (switchButton) {
            switchButton.textContent = 'تسجيل الدخول إلى الوضع العائلي';
        }
        if (familyModeBtn) {
            familyModeBtn.classList.remove('hidden');
        }
    }

    if (appData.movies.length > 0) {
        console.log(`✅ Initializing app with ${appData.movies.length} movies from localStorage`);
        console.log("Calling populateSelects()...");
        populateSelects();
        console.log("Calling updateCounters()...");
        updateCounters();
        console.log("Calling displayMovies()...");
        displayMovies();
        console.log("✅ All display functions completed");
    } else {
        console.log("⏳ No movies yet - UI initialized, waiting for Worker to fetch data...");
        // Still populate selects and update counters even without movies
        // This ensures the UI is ready when movies arrive
        console.log("Calling populateSelects()...");
        populateSelects();
        console.log("Calling updateCounters()...");
        updateCounters();
        console.log("UI ready - waiting for data from Worker");
    }
    isInitialized = true;
    console.log("=== initializeApplication END ===");
}

function logout() {
    localStorage.removeItem('app_login');
    localStorage.removeItem('app_family_mode');
    location.reload();
}

function hidePrivateSections() {
    const privateSectionsBtn = document.querySelector('.category-menu-btn[onclick*="privateSections"]');
    const privateFavoritesBtn = document.querySelector('.category-menu-btn[onclick*="privateFavoritesSections"]');

    if (privateSectionsBtn) privateSectionsBtn.style.display = 'none';
    if (privateFavoritesBtn) privateFavoritesBtn.style.display = 'none';
}

function showPrivateSections() {
    const privateSectionsBtn = document.querySelector('.category-menu-btn[onclick*="privateSections"]');
    const privateFavoritesBtn = document.querySelector('.category-menu-btn[onclick*="privateFavoritesSections"]');

    if (privateSectionsBtn) privateSectionsBtn.style.display = '';
    if (privateFavoritesBtn) privateFavoritesBtn.style.display = '';
}

// --- Data Management ---

// دالة جديدة لتحميل البيانات من IndexedDB
async function loadDataFromIndexedDB() {
    try {
        console.log("=== loadDataFromIndexedDB START ===");

        // التحقق من وجود بيانات في IndexedDB
        const hasData = await storageManagerInstance.hasStoredData();
        console.log("IndexedDB has data:", hasData);

        if (hasData) {
            // جلب جميع الأفلام
            const movies = await storageManagerInstance.getAllMovies();
            appData.movies = movies;
            console.log(`✅ Loaded ${appData.movies.length} movies from IndexedDB`);

            // جلب الإعدادات من localStorage (صغيرة الحجم)
            const savedSettings = storageManagerInstance.getSettings();
            if (savedSettings) {
                appData.settings = { ...appData.settings, ...savedSettings };
            }

            // جلب البيانات الوصفية
            const categoryTotalCounts = await storageManagerInstance.getMetadata('categoryTotalCounts');
            if (categoryTotalCounts) {
                appData.categoryTotalCounts = categoryTotalCounts;
            }

            // Load allowed sections
            const allowedSections = await storageManagerInstance.getMetadata('allowedSections');
            if (allowedSections) {
                appData.allowedSections = allowedSections;
            } else {
                appData.allowedSections = getAllAvailableSections();
            }

            // Load blocked sites
            const blockedSites = await storageManagerInstance.getMetadata('blockedSites');
            if (blockedSites) {
                appData.blockedSites = blockedSites;
            } else {
                appData.blockedSites = [];
            }

            // Check if full sync has been completed
            const fullSyncCompleted = await storageManagerInstance.getMetadata('full_sync_completed');
            const fullSyncDate = await storageManagerInstance.getMetadata('full_sync_date');

            console.log(`Family mode is: ${appData.settings.familyMode}`);
            console.log(`Full sync completed: ${fullSyncCompleted}, Date: ${fullSyncDate}`);
            console.log(`Allowed sections: ${appData.allowedSections.join(', ')}`);

            appData.hasFullSyncData = fullSyncCompleted === true;

            console.log("=== loadDataFromIndexedDB END (SUCCESS) ===");
            return true;
        }

        console.log("❌ No data in IndexedDB");
        console.log("=== loadDataFromIndexedDB END (NO DATA) ===");
        return false;
    } catch (error) {
        console.error('Error loading data from IndexedDB:', error);
        console.log("=== loadDataFromIndexedDB END (ERROR) ===");
        return false;
    }
}

// الاحتفاظ بالدالة القديمة للتوافق مع الكود القديم
function loadDataFromLocalStorage() {
    console.log("⚠️ loadDataFromLocalStorage is deprecated. Use loadDataFromIndexedDB instead.");
    return false;
}

// دالة محسّنة لحفظ البيانات في IndexedDB (غير متزامنة)
async function saveData() {
    try {
        console.log(`🔄 Starting to save ${appData.movies.length} movies to IndexedDB...`);

        // حفظ الأفلام في IndexedDB بشكل دفعي (أسرع)
        await storageManagerInstance.saveMoviesBatch(appData.movies, (processed, total) => {
            if (processed % 500 === 0) {
                console.log(`💾 Saved ${processed}/${total} movies...`);
            }
        });

        // حفظ الإعدادات في localStorage (صغيرة الحجم)
        storageManagerInstance.saveSettings(appData.settings);

        // حفظ الإعدادات في ConfigManager أيضاً
        if (configManagerInstance) {
            saveCurrentConfig();
        }

        // حفظ البيانات الوصفية في IndexedDB
        await storageManagerInstance.saveMetadata('categoryTotalCounts', appData.categoryTotalCounts);
        await storageManagerInstance.saveMetadata('lastSaved', new Date().toISOString());

        // Save allowed sections
        if (appData.allowedSections && appData.allowedSections.length > 0) {
            await storageManagerInstance.saveMetadata('allowedSections', appData.allowedSections);
        }

        // Save blocked sites
        if (appData.blockedSites && appData.blockedSites.length > 0) {
            await storageManagerInstance.saveMetadata('blockedSites', appData.blockedSites);
        }

        console.log(`✅ Data saved successfully: ${appData.movies.length} movies`);
        console.log(`saveData - familyMode being saved:`, appData.settings.familyMode);
        console.log(`saveData - allowedSections being saved:`, appData.allowedSections);
        console.log(`saveData - blockedSites being saved:`, appData.blockedSites);

        // Log if full sync data is being saved
        const isFullSyncCompleted = await storageManagerInstance.getMetadata('full_sync_completed') === true;
        if (isFullSyncCompleted) {
            console.log('Full sync data is being persisted in IndexedDB');
        }
    } catch (error) {
        console.error('❌ Error saving data to IndexedDB:', error);
        // محاولة الحفظ في localStorage كخطة احتياطية
        try {
            console.log('⚠️ Attempting fallback to localStorage...');
            const dataToSave = {
                movies_info: appData.movies.slice(0, 1000), // حفظ أول 1000 فيلم فقط
                settings: appData.settings,
                categoryTotalCounts: appData.categoryTotalCounts,
                lastSaved: new Date().toISOString()
            };
            localStorage.setItem('app_database_backup', JSON.stringify(dataToSave));
            console.log('✅ Fallback save to localStorage successful (limited to 1000 movies)');
        } catch (fallbackError) {
            console.error('❌ Fallback save also failed:', fallbackError);
        }
    }
}

function setupWorkerListener() {
    dataWorker = new Worker('worker.js');
    const loadingIndicator = document.getElementById('loadingIndicator');
    const progressFill = document.getElementById('loadingProgressFill');
    const progressText = document.getElementById('loadingProgressText');

    // Numeric Progress Counter Elements
    const numericCounter = document.getElementById('numericProgressCounter');
    const counterPercentage = document.getElementById('counterPercentage');
    const counterText = document.getElementById('counterText');
    const counterDetails = document.getElementById('counterDetails');
    const counterRingProgress = document.getElementById('counterRingProgress');
    const circumference = 2 * Math.PI * 85; // 534.07

    let lastDataWasInitial = false;
    let isFullSyncInProgress = false;

    dataWorker.onmessage = function(e) {
        const { type, payload } = e.data;
        switch (type) {
            case 'fullSyncStart':
                console.log('WORKER EVENT: Full sync started');
                isFullSyncInProgress = true;
                break;
            case 'fullSyncComplete':
                console.log('WORKER EVENT: Full sync completed');
                isFullSyncInProgress = false;
                // Mark that full sync has been completed in IndexedDB
                (async () => {
                    await storageManagerInstance.saveMetadata('full_sync_completed', true);
                    await storageManagerInstance.saveMetadata('full_sync_date', new Date().toISOString());
                    console.log('✅ Full sync completion flag saved to IndexedDB');
                })();
                break;
            case 'manifest':
            case 'save-manifest':
                console.log('WORKER EVENT: Received manifest', payload);
                appData.categoryTotalCounts = payload;
                // حفظ manifest في IndexedDB
                (async () => {
                    await storageManagerInstance.saveMetadata('categoryTotalCounts', payload);
                })();
                updateCounters();
                break;
            case 'data':
                console.log(`WORKER EVENT: Received data payload with ${payload.movies.length} movies. isInitial: ${payload.isInitial}`);
                console.log(`WORKER EVENT: hasFullSyncData: ${payload.hasFullSyncData}`);
                console.log(`WORKER EVENT: appData.movies.length before: ${appData.movies.length}`);

                // عرض معلومات الدفعة إذا كانت موجودة
                if (payload.chunkInfo) {
                    const { current, total, moviesInChunk, totalMovies } = payload.chunkInfo;
                    console.log(`📦 CHUNK INFO: Batch ${current}/${total} - ${moviesInChunk} movies (Total: ${totalMovies})`);
                }

                lastDataWasInitial = payload.isInitial;

                // If this is initial load and we already have data from localStorage, skip it
                if (payload.isInitial && appData.movies.length > 0 && !payload.chunkInfo) {
                    console.log('✅ WORKER EVENT: Initial load received but we already have data from localStorage - SKIPPING to preserve favorites');
                    // Don't add the initial data - we already have the saved data with favorites
                } else if (payload.isInitial && payload.hasFullSyncData && appData.hasFullSyncData && !payload.chunkInfo) {
                    console.log('WORKER EVENT: Merging initial load with existing full sync data');
                    // Parse and merge, avoiding duplicates
                    parseAndAddMovies(payload.movies, payload.isInitial);
                } else {
                    console.log('WORKER EVENT: Adding movies from payload');
                    parseAndAddMovies(payload.movies, payload.isInitial);

                    // تحديث العرض بعد كل دفعة
                    if (payload.chunkInfo) {
                        updateCounters();
                        displayMovies();
                        console.log(`✅ UI updated after chunk ${payload.chunkInfo.current}/${payload.chunkInfo.total}`);
                    }
                }
                console.log(`WORKER EVENT: appData.movies.length after: ${appData.movies.length}`);
                break;
            case 'settings':
                console.log('WORKER EVENT: Received settings', payload);
                // Preserve familyMode from localStorage
                const currentFamilyMode = appData.settings.familyMode;
                const savedFamilyMode = localStorage.getItem('app_family_mode');
                appData.settings = { ...appData.settings, ...payload };
                // Restore familyMode from localStorage if it exists
                if (savedFamilyMode === 'true') {
                    appData.settings.familyMode = true;
                } else if (savedFamilyMode === 'false') {
                    appData.settings.familyMode = false;
                } else {
                    appData.settings.familyMode = currentFamilyMode;
                }
                console.log('WORKER EVENT: familyMode after settings update:', appData.settings.familyMode);
                break;
            case 'progress':
                // Update top progress bar
                loadingIndicator.classList.remove('hidden');
                progressFill.style.width = `${payload.progress}%`;
                progressText.textContent = payload.text;

                // Update numeric counter
                numericCounter.classList.remove('hidden');
                const progress = payload.progress || 0;
                const offset = circumference - (progress / 100) * circumference;

                counterPercentage.textContent = `${Math.round(progress)}%`;
                counterRingProgress.style.strokeDashoffset = offset;
                counterText.textContent = payload.text || 'جاري التحميل...';

                // Add details if available (chunk info)
                if (payload.chunkInfo) {
                    const { current, total } = payload.chunkInfo;
                    counterDetails.textContent = `الدفعة ${current} من ${total}`;
                } else {
                    counterDetails.textContent = '';
                }
                break;
            case 'done':
                console.log('WORKER EVENT: Done.');
                console.log('WORKER EVENT: familyMode at done:', appData.settings.familyMode);
                console.log('WORKER EVENT: isInitialized:', isInitialized);
                console.log('WORKER EVENT: appData.movies.length:', appData.movies.length);

                // Always re-render if we have movies, regardless of initialization state
                if (appData.movies.length > 0) {
                    console.log('✅ WORKER EVENT: Movies loaded, re-rendering view.');
                    console.log('WORKER EVENT: familyMode before re-render:', appData.settings.familyMode);
                    populateSelects();
                    updateCounters();
                    displayMovies();
                    updateLoadMoreButton();
                } else if (isInitialized) {
                    console.log('App is initialized but no movies yet.');
                }

                if (lastDataWasInitial) {
                    console.log("Initial load completed, data already merged with localStorage data.");
                    lastDataWasInitial = false; // Reset flag
                }

                saveData();

                // Hide both progress indicators
                setTimeout(() => {
                    loadingIndicator.classList.add('hidden');
                    numericCounter.classList.add('hidden');
                }, 1500);
                break;
            case 'error':
                console.error('Error from worker:', payload);
                progressText.textContent = `فشل: ${payload}`;
                counterText.textContent = `فشل: ${payload}`;
                counterPercentage.textContent = '❌';
                alert(`حدث خطأ فادح أثناء تحميل البيانات: ${payload}`);
                setTimeout(() => {
                    loadingIndicator.classList.add('hidden');
                    numericCounter.classList.add('hidden');
                }, 3000);
                break;
        }
    };
    dataWorker.onerror = (e) => console.error('An error occurred in the worker:', e);
}

function syncAllData() {
    if (confirm('هل تريد مزامنة جميع البيانات من الملفات المصدر؟')) {
        console.log('Starting full sync...');
        dataWorker.postMessage({ command: 'full-sync' });
    }
}

function parseAndAddMovies(movies, isInitial = false) {
    console.log(`Parsing ${movies.length} movies. isInitial: ${isInitial}`);

    const normalizeTitle = (title) => {
        return title.toLowerCase()
            .replace(/[^\w\s؀-ۿ]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    };

    const existingMoviesMap = new Map();

    appData.movies.forEach(movie => {
        const normalizedTitle = normalizeTitle(movie.title);
        if (!existingMoviesMap.has(normalizedTitle)) {
            existingMoviesMap.set(normalizedTitle, {
                category: new Map(),
                movies: []
            });
        }

        const categoryMap = existingMoviesMap.get(normalizedTitle).category;
        if (!categoryMap.has(movie.category)) {
            categoryMap.set(movie.category, new Set());
        }
        categoryMap.get(movie.category).add(movie.site);
        existingMoviesMap.get(normalizedTitle).movies.push(movie);
    });

    let newMoviesAdded = 0;
    let updatedMovies = 0;

    movies.forEach(movie => {
        const movieData = {
            id: movie.id || movie.movies_id || `movie_${Date.now()}_${Math.random()}`.replace('.',''),
            title: movie.title || movie.movies_name || movie.series_name || movie.name || 'بدون عنوان',
            imageUrl: movie.imageUrl || movie.movies_img || movie.series_img || movie.img || 'public/placeholder.svg',
            link: movie.link || movie.movies_href || movie.series_href || movie.href || '#',
            category: movie.category || movie.movies_category || 'all',
            hidden: movie.hidden || movie.movies_hidden || false,
            site: extractSiteName(movie.link || movie.movies_href || movie.series_href || movie.href || ''),
            dateAdded: movie.dateAdded || movie.addedDate || new Date().toISOString(),
            isFavorite: movie.isFavorite || false
        };

        const normalizedTitle = normalizeTitle(movieData.title);
        const allowDuplicate = sectionsAllowingDuplicates.includes(movieData.category);

        if (existingMoviesMap.has(normalizedTitle)) {
            const movieInfo = existingMoviesMap.get(normalizedTitle);
            const categoryMap = movieInfo.category;

            if (categoryMap.has(movieData.category)) {
                const sitesInCategory = categoryMap.get(movieData.category);

                if (sitesInCategory.has(movieData.site) && !allowDuplicate) {
                    return;
                }

                if (!sitesInCategory.has(movieData.site)) {
                    appData.movies.push(movieData);
                    sitesInCategory.add(movieData.site);
                    newMoviesAdded++;
                    return;
                }
            } else {
                categoryMap.set(movieData.category, new Set([movieData.site]));
                appData.movies.push(movieData);
                newMoviesAdded++;
                return;
            }
        } else {
            existingMoviesMap.set(normalizedTitle, {
                category: new Map(),
                movies: []
            });
            existingMoviesMap.get(normalizedTitle).category.set(movieData.category, new Set([movieData.site]));
            appData.movies.push(movieData);
            newMoviesAdded++;
        }
    });

    console.log(`Finished parsing. Added ${newMoviesAdded} new movies, updated ${updatedMovies} movies. Total movies now: ${appData.movies.length}`);
}

async function exportToMultipleFiles() {
    const loadingIndicator = document.getElementById('loadingIndicator');
    const progressFill = document.getElementById('loadingProgressFill');
    const progressText = document.getElementById('loadingProgressText');
    loadingIndicator.classList.remove('hidden');
    progressFill.style.width = '0%';
    progressText.textContent = 'بدء عملية التصدير...';
    try {
        const allMovies = appData.movies;
        const categories = [...new Set(allMovies.map(m => m.category))];
        if (typeof JSZip === 'undefined') {
            alert('JSZip غير متوفر.');
            loadingIndicator.classList.add('hidden');
            return;
        }
        const zip = new JSZip();
        const chunksDir = zip.folder("database_chunks");
        const categoryTotalCounts = {};
        categories.forEach(category => {
            categoryTotalCounts[category] = allMovies.filter(m => m.category === category).length;
        });
        chunksDir.file('manifest.json', JSON.stringify(categoryTotalCounts, null, 2));
        progressText.textContent = 'تم إنشاء بيان العد...';
        progressFill.style.width = '5%';
        let initialMovies = [];
        categories.forEach(category => {
            const moviesInCategory = allMovies.filter(m => m.category === category);
            initialMovies = initialMovies.concat(moviesInCategory.slice(0, 200));
        });
        const appDb1 = { movies_info: initialMovies, settings: appData.settings };
        chunksDir.file('app_database1.json', JSON.stringify(appDb1, null, 2));
        progressText.textContent = 'تم إنشاء ملف البيانات الأولي...';
        progressFill.style.width = '10%';
        for (let i = 0; i < categories.length; i++) {
            const category = categories[i];
            const moviesInCategory = allMovies.filter(m => m.category === category);
            chunksDir.file(`${category}.json`, JSON.stringify({ movies_info: moviesInCategory }, null, 2));
            const progress = 10 + Math.round(((i + 1) / categories.length) * 70);
            progressFill.style.width = `${progress}%`;
            progressText.textContent = `جارٍ تجهيز ملف ${category}...`;
            await new Promise(resolve => setTimeout(resolve, 30));
        }
        progressText.textContent = 'جاري إنشاء أرشيف التصدير...';
        const blob = await zip.generateAsync({ type: 'blob' }, metadata => {
            const pct = Math.round(80 + (metadata.percent / 100) * 20);
            progressFill.style.width = `${pct}%`;
            progressText.textContent = `ضغط الأرشيف... ${Math.round(metadata.percent)}%`;
        });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `database_chunks_export_${new Date().toISOString().split('T')[0]}.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(a.href);
        progressFill.style.width = '100%';
        progressText.textContent = 'اكتمل التصدير!';
        setTimeout(() => loadingIndicator.classList.add('hidden'), 2000);
    } catch (error) {
        console.error('Error exporting to multiple files:', error);
        alert('حدث خطأ أثناء تصدير البيانات');
        loadingIndicator.classList.add('hidden');
    }
}

function extractSiteName(url) {
    try {
        return new URL(url).hostname.replace('www.', '');
    } catch {
        return 'unknown';
    }
}

const sectionsAllowingDuplicates = ['franchises', 'indian', 'horror', 'stars', 'selected1', 'selected2', 'favorites1', 'favorites2', 'selected_r', 'selected_s', 'selected_x', 'thursday_night'];

function isDuplicateMovie(link, category) {
    if (sectionsAllowingDuplicates.includes(category)) return false;
    return appData.movies.some(m => m.link === link && m.category === category);
}

function quickAddMovie() {
    const link = document.getElementById('quickAddLink').value.trim();
    const name = document.getElementById('quickAddName').value.trim();
    const category = document.getElementById('quickAddCategory').value;
    if (!link || !category) return alert('الرجاء إدخال رابط الفيلم واختيار القسم');
    if (isDuplicateMovie(link, category)) return alert('هذا الفيلم موجود بالفعل في هذا القسم');
    const movie = { id: `movie_${Date.now()}`, title: name || 'فيلم بدون عنوان', imageUrl: 'public/placeholder.svg', link, category, hidden: false, site: extractSiteName(link), dateAdded: new Date().toISOString(), isFavorite: false };
    appData.movies.push(movie);
    saveData();
    updateCounters();
    if (appData.currentSection === category || appData.currentSection === 'all') displayMovies();
    document.getElementById('quickAddLink').value = '';
    document.getElementById('quickAddName').value = '';
    alert('تم إضافة الفيلم بنجاح');
}

function searchInternal() {
    const query = document.getElementById('searchInput').value.trim();
    if (!query) {
        alert('الرجاء إدخال كلمة البحث');
        return;
    }

    console.log(`🔍 Searching for: "${query}"`);

    // البحث عن الأفلام التي تحتوي على جزء من الاسم
    const searchResults = appData.movies.filter(movie => {
        // تجاهل الأفلام المخفية والخاصة إذا كان في وضع عائلي
        if (appData.settings.familyMode && privateCategories.includes(movie.category)) return false;
        if (movie.hidden) return false;

        // البحث في العنوان (جزء من الاسم)
        return movie.title.toLowerCase().includes(query.toLowerCase());
    });

    console.log(`✅ Found ${searchResults.length} movies matching "${query}"`);

    if (searchResults.length === 0) {
        alert(`لم يتم العثور على أفلام تطابق "${query}"`);
        return;
    }

    // تخزين نتائج البحث مؤقتاً
    appData.searchResults = searchResults;
    appData.currentSearchQuery = query; // تخزين الاستعلام
    appData.isSearchMode = true;
    appData.currentPage = 1;

    // عرض النتائج
    displaySearchResults();

    // التمرير التلقائي إلى نتائج البحث
    setTimeout(() => {
        const moviesContainer = document.getElementById('moviesContainer');
        const header = document.querySelector('.app-header');
        if (moviesContainer && header) {
            const headerHeight = header.offsetHeight;
            const containerTop = moviesContainer.getBoundingClientRect().top + window.pageYOffset;

            window.scrollTo({
                top: containerTop - headerHeight,
                behavior: 'smooth'
            });
        }
    }, 100);
}

function displaySearchResults() {
    const container = document.getElementById('moviesContainer');
    container.innerHTML = '';

    const results = appData.searchResults || [];
    const itemsPerPage = appData.itemsPerPage;
    const startIndex = (appData.currentPage - 1) * itemsPerPage;
    const endIndex = startIndex + itemsPerPage;
    const moviesToShow = results.slice(startIndex, endIndex);

    if (moviesToShow.length === 0) {
        container.innerHTML = '<p style="text-align: center; padding: 2rem; color: hsl(var(--text-secondary));">لا توجد نتائج</p>';
        updatePagination(results.length);
        return;
    }

    // عرض عنوان البحث
    const searchTitle = document.getElementById('sectionTitle');
    if (searchTitle) {
        searchTitle.textContent = `🔍 نتائج البحث: "${appData.currentSearchQuery}" (${results.length} نتيجة)`;
    }

    // عرض الأفلام
    moviesToShow.forEach((movie, index) => {
        const movieCard = createMovieCard(movie, startIndex + index + 1);
        container.appendChild(movieCard);
    });

    // تحديث الترقيم
    updatePagination(results.length);
}



function showCopyNotification(text) {
    // إنشاء عنصر التنبيه
    const notification = document.createElement('div');
    notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: linear-gradient(135deg, #4CAF50, #45a049);
        color: white;
        padding: 12px 20px;
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
        z-index: 10000;
        font-size: 14px;
        font-weight: bold;
        animation: slideIn 0.3s ease-out;
        max-width: 300px;
        word-wrap: break-word;
    `;
    notification.textContent = `✅ تم نسخ: "${text.substring(0, 30)}${text.length > 30 ? '...' : ''}"`;

    // إضافة أنيميشن
    const style = document.createElement('style');
    style.textContent = `
        @keyframes slideIn {
            from {
                transform: translateX(400px);
                opacity: 0;
            }
            to {
                transform: translateX(0);
                opacity: 1;
            }
        }
        @keyframes slideOut {
            from {
                transform: translateX(0);
                opacity: 1;
            }
            to {
                transform: translateX(400px);
                opacity: 0;
            }
        }
    `;
    if (!document.querySelector('style[data-copy-animation]')) {
        style.setAttribute('data-copy-animation', 'true');
        document.head.appendChild(style);
    }

    document.body.appendChild(notification);

    // إزالة التنبيه بعد 2 ثانية
    setTimeout(() => {
        notification.style.animation = 'slideOut 0.3s ease-out';
        setTimeout(() => notification.remove(), 300);
    }, 2000);
}

function showSuccessNotification(message) {
    // إنشاء عنصر التنبيه
    const notification = document.createElement('div');
    notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: linear-gradient(135deg, #4CAF50, #45a049);
        color: white;
        padding: 15px 25px;
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
        z-index: 10000;
        font-size: 16px;
        font-weight: bold;
        animation: slideIn 0.3s ease-out;
        max-width: 350px;
        word-wrap: break-word;
    `;
    notification.textContent = message;

    // إضافة أنيميشن (إذا لم يكن موجوداً)
    if (!document.querySelector('style[data-copy-animation]')) {
        const style = document.createElement('style');
        style.textContent = `
            @keyframes slideIn {
                from {
                    transform: translateX(400px);
                    opacity: 0;
                }
                to {
                    transform: translateX(0);
                    opacity: 1;
                }
            }
            @keyframes slideOut {
                from {
                    transform: translateX(0);
                    opacity: 1;
                }
                to {
                    transform: translateX(400px);
                    opacity: 0;
                }
            }
        `;
        style.setAttribute('data-copy-animation', 'true');
        document.head.appendChild(style);
    }

    document.body.appendChild(notification);

    // إزالة التنبيه بعد 2.5 ثانية
    setTimeout(() => {
        notification.style.animation = 'slideOut 0.3s ease-out';
        setTimeout(() => notification.remove(), 300);
    }, 2500);
}

function searchGoogle() {
    const query = document.getElementById('searchInput').value.trim();
    if (query) {
        const searchQuery = `مشاهدة فيلم ${query}`;
        window.open(`https://www.google.com/search?q=${encodeURIComponent(searchQuery)}`, '_blank');
    }
}

function searchYandex() {
    const query = document.getElementById('searchInput').value.trim();
    if (query) {
        const searchQuery = `مشاهدة فيلم ${query}`;
        window.open(`https://yandex.com/search/?text=${encodeURIComponent(searchQuery)}`, '_blank');
    }
}

function setupSearchSuggestions() { /* Placeholder */ }

function displayMovies() {
    const container = document.getElementById('moviesContainer');
    let moviesToShow = [];

    // أقسام المفضلات التي لا يجب عرضها في قسم "جميع الأفلام"
    const favoriteCategories = ['selected1', 'selected2', 'favorites1', 'favorites2', 'selected_r', 'selected_s', 'selected_x', 'thursday_night'];

    console.log('displayMovies - familyMode:', appData.settings.familyMode);
    console.log('displayMovies - currentSection:', appData.currentSection);
    console.log('displayMovies - cocktailMode:', appData.cocktailMode);

    if (appData.currentSection === 'all' && appData.cocktailMode) {
        console.log("Displaying movies in cocktail mode");
        let allCategories = [...new Set(appData.movies.map(m => m.category))];
        let categories;
        if (appData.settings.familyMode) {
            console.log("Family mode is ON - filtering private categories");
            categories = allCategories.filter(cat => !privateCategories.includes(cat));
            console.log("Categories after filtering:", categories);
        } else {
            console.log("Family mode is OFF - showing all categories");
            categories = allCategories;
        }

        // استبعاد أقسام المفضلات من قسم "all"
        console.log("Filtering out favorite categories from 'all' section");
        categories = categories.filter(cat => !favoriteCategories.includes(cat));

        // Apply allowedSections filter if set
        if (appData.allowedSections && appData.allowedSections.length > 0) {
            console.log("Applying allowedSections filter:", appData.allowedSections);
            categories = categories.filter(cat => appData.allowedSections.includes(cat));
        }

        const categoryMovies = new Map();
        appData.movies.forEach(movie => {
            if (movie.hidden || (appData.settings.familyMode && privateCategories.includes(movie.category)) || movie.hideFromAll) {
                return;
            }
            // Check if movie's site is blocked
            if (appData.blockedSites && appData.blockedSites.includes(movie.site)) {
                return;
            }
            if (categories.includes(movie.category)) {
                if (!categoryMovies.has(movie.category)) {
                    categoryMovies.set(movie.category, []);
                }
                categoryMovies.get(movie.category).push(movie);
            }
        });

        categoryMovies.forEach(movies => {
            movies.sort((a, b) => new Date(b.dateAdded) - new Date(a.dateAdded));
        });

        let allMoviesExhausted = false;
        let movieIndex = 0;
        while (!allMoviesExhausted) {
            allMoviesExhausted = true;
            categories.forEach(category => {
                const movies = categoryMovies.get(category);
                if (movies && movieIndex < movies.length) {
                    moviesToShow.push(movies[movieIndex]);
                    allMoviesExhausted = false;
                }
            });
            movieIndex++;
        }
        console.log(`Created cocktail with ${moviesToShow.length} movies from ${categories.length} categories`);
    } else {
        moviesToShow = appData.movies.filter(movie => {
            if (appData.settings.familyMode && privateCategories.includes(movie.category)) return false;
            if (movie.hidden) return false;
            if (appData.currentSection === 'all') {
                // استبعاد أقسام المفضلات من قسم "all"
                if (favoriteCategories.includes(movie.category)) return false;
                // Check if movie is hidden from 'all' section
                if (movie.hideFromAll) return false;
                // Check if movie's site is blocked
                if (appData.blockedSites && appData.blockedSites.includes(movie.site)) return false;
                // Check if this section is allowed to be displayed in 'all' section
                if (appData.allowedSections && appData.allowedSections.length > 0) {
                    return appData.allowedSections.includes(movie.category);
                }
                return true;
            }
            return movie.category === appData.currentSection;
        });
    }

    console.log(`Displaying movies. Current section: ${appData.currentSection}. Total movies to show: ${moviesToShow.length}`);
    container.innerHTML = '';

    if (appData.movies.length > 0 && !document.querySelector('.section-btn.active')) {
        appData.cocktailMode = true;
        showSection('all');
        return;
    }

    if (!appData.cocktailMode) {
        const sortBy = document.getElementById('sortBy').value;
        const siteSort = document.getElementById('siteSort').value;
        if (sortBy === 'site' && siteSort) {
            moviesToShow = moviesToShow.filter(movie => movie.site === siteSort);
        }
        moviesToShow = sortMovies(moviesToShow, sortBy);
    }

    const startIndex = (appData.currentPage - 1) * appData.itemsPerPage;
    const paginatedMovies = moviesToShow.slice(startIndex, startIndex + appData.itemsPerPage);

    paginatedMovies.forEach((movie, index) => {
        container.appendChild(createMovieCard(movie, startIndex + index + 1));
    });
    updatePagination(moviesToShow.length);
    updateLoadMoreButton();
}

function createMovieCard(movie, index) {
    const card = document.createElement('div');
    card.className = 'movie-card';

    // تحديد ما إذا كان القسم الحالي هو S1 أو S2
    const isS1orS2 = appData.currentSection === 's1' || appData.currentSection === 's2';

    // زر الإخفاء السريع (فقط في أقسام S1 و S2)
    const hideButton = isS1orS2 ? `<button class="btn-hide-quick ${movie.hideFromAll ? 'active' : ''}" onclick="toggleHideFromAll('${movie.id}', event)" title="${movie.hideFromAll ? 'إظهار في جميع الأفلام' : 'إخفاء من جميع الأفلام'}">${movie.hideFromAll ? '🚫' : '👁️'}</button>` : '';

    card.innerHTML = `
        <div class="movie-poster-container">
            <img src="${movie.imageUrl}" alt="${movie.title}" class="movie-poster" onerror="this.onerror=null;this.src='public/placeholder.svg';">
            <span class="movie-index">${index}</span>
            ${hideButton}
            <div class="movie-title-overlay">
                <h3 class="movie-title" title="${movie.title}">${movie.title}</h3>
            </div>
        </div>
        <div class="movie-info">
            <div class="movie-actions">
                <button class="btn-favorite ${movie.isFavorite ? 'active' : ''}" onclick="toggleFavorite('${movie.id}', event)" title="إضافة للمفضلة">⭐</button>
                <span class="movie-site" title="${movie.site}">${movie.site}</span>
                <button class="btn-edit" onclick="openEditModal('${movie.id}', event)" title="تعديل">⋮</button>
            </div>
        </div>
    `;
    card.querySelector('.movie-title').addEventListener('mouseup', e => {
        e.stopPropagation();
        const selectedText = window.getSelection().toString().trim();
        if (selectedText) {
            navigator.clipboard.writeText(selectedText)
                .then(() => {
                    console.log(`✅ تم نسخ: "${selectedText}"`);
                    // إظهار تنبيه بصري
                    showCopyNotification(selectedText);
                })
                .catch(err => console.error('فشل النسخ:', err));
        }
    });
    card.addEventListener('click', e => {
        if (!e.target.closest('.movie-actions') && !e.target.closest('.movie-title') && !e.target.closest('.btn-hide-quick')) {
            window.open(movie.link, '_blank');
        }
    });
    return card;
}

function sortMovies(movies, sortBy) {
    const sorted = [...movies];
    switch (sortBy) {
        case 'date_asc': return sorted.sort((a, b) => new Date(a.dateAdded) - new Date(b.dateAdded));
        case 'date_desc': return sorted.sort((a, b) => new Date(b.dateAdded) - new Date(a.dateAdded));
        case 'name_asc': return sorted.sort((a, b) => a.title.localeCompare(b.title, 'ar'));
        case 'name_desc': return sorted.sort((a, b) => b.title.localeCompare(a.title, 'ar'));
        case 'site': return sorted.sort((a, b) => a.site.localeCompare(b.site));
        default: return sorted.sort((a, b) => new Date(b.dateAdded) - new Date(a.dateAdded));
    }
}

function handleSortChange() {
    const sortBy = document.getElementById('sortBy').value;
    const siteSortContainer = document.getElementById('siteSortContainer');

    if (sortBy === 'cocktail') {
        appData.cocktailMode = true;
        siteSortContainer.classList.add('hidden');
        if (appData.currentSection !== 'all') {
            showSection('all');
        } else {
            displayMovies();
        }
        return;
    } else {
        appData.cocktailMode = false;
    }

    if (sortBy === 'site') {
        populateSiteSort();
        siteSortContainer.classList.remove('hidden');
    } else {
        siteSortContainer.classList.add('hidden');
    }

    appData.currentPage = 1;
    displayMovies();
}

function populateSiteSort() {
    const siteSortSelect = document.getElementById('siteSort');
    const moviesInCurrentSection = appData.movies.filter(movie => {
        if (appData.settings.familyMode && privateCategories.includes(movie.category)) return false;
        if (movie.hidden) return false;
        if (appData.currentSection === 'all') return true;
        return movie.category === appData.currentSection;
    });
    const sites = [...new Set(moviesInCurrentSection.map(m => m.site))].sort();
    siteSortSelect.innerHTML = '<option value="">كل المواقع</option>';
    sites.forEach(site => {
        const option = document.createElement('option');
        option.value = site;
        option.textContent = `${site} (${moviesInCurrentSection.filter(m => m.site === site).length})`;
        siteSortSelect.appendChild(option);
    });
}

function showSection(section, event) {
    appData.currentSection = section;
    appData.currentPage = 1;
    appData.isSearchMode = false; // إعادة تعيين وضع البحث
    appData.searchResults = []; // مسح نتائج البحث
    document.querySelectorAll('.section-btn, .category-menu-btn').forEach(btn => btn.classList.remove('active'));

    if (section !== 'all') {
        appData.cocktailMode = false;
        document.getElementById('sortBy').value = 'date_desc';
    }

    if (event) {
        const clickedButton = event.target.closest('.section-btn, .category-menu-btn');
        if (clickedButton) {
            clickedButton.classList.add('active');
            const sectionTitleEl = document.getElementById('sectionTitle');
            if (sectionTitleEl) {
                const buttonClone = clickedButton.cloneNode(true);
                const counterSpan = buttonClone.querySelector('.counter');
                if (counterSpan) counterSpan.remove();
                sectionTitleEl.textContent = buttonClone.textContent.trim();
            }
        }
    } else {
        const sectionButton = document.querySelector(`.section-btn[onclick*="'${section}'"]`);
        if (sectionButton) {
            sectionButton.classList.add('active');
            const sectionTitleEl = document.getElementById('sectionTitle');
            if (sectionTitleEl) {
                const buttonClone = sectionButton.cloneNode(true);
                const counterSpan = buttonClone.querySelector('.counter');
                if (counterSpan) counterSpan.remove();
                sectionTitleEl.textContent = buttonClone.textContent.trim();
            }
        }

        if (section === 'old_arabic' || section === 'new_arabic' || section === 'series' ||
            section === 'foreign1' || section === 'foreign2' || section === 'foreign3') {
            document.getElementById('generalSections').classList.remove('hidden');
        }

        if (section === 'all') {
            appData.cocktailMode = true;
            document.getElementById('sortBy').value = 'cocktail';
        }
    }

    document.querySelectorAll('.sections-dropdown').forEach(dd => dd.classList.add('hidden'));
    displayMovies();
    const moviesContainer = document.getElementById('moviesContainer');
    if (moviesContainer) moviesContainer.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function updateCounters() {
    const allMovies = appData.movies.filter(m => !m.hidden);
    const familyMode = appData.settings.familyMode;
    const currentCounts = {};
    const allCategories = new Set(Object.keys(appData.categoryTotalCounts).concat(appData.movies.map(m => m.category)));

    // أقسام المفضلات التي لا يجب احتسابها في قسم "جميع الأفلام"
    const favoriteCategories = ['selected1', 'selected2', 'favorites1', 'favorites2', 'selected_r', 'selected_s', 'selected_x', 'thursday_night'];

    allCategories.forEach(section => {
        currentCounts[section] = allMovies.filter(m => m.category === section).length;
    });

    // احتساب قسم "all" مع استبعاد أقسام المفضلات
    currentCounts['all'] = allMovies.filter(m => {
        // استبعاد الأقسام الخاصة في الوضع العائلي
        if (familyMode && privateCategories.includes(m.category)) return false;
        // استبعاد أقسام المفضلات (لأنها نسخ من الأفلام الأصلية)
        if (favoriteCategories.includes(m.category)) return false;
        return true;
    }).length;

    for (const section in currentCounts) {
        if (section !== 'all') {
            appData.categoryTotalCounts[section] = currentCounts[section];
        }
    }

    for (const section in currentCounts) {
        const counter = document.getElementById(`counter-${section}`);
        if (counter) {
            counter.textContent = `${currentCounts[section]}`;
        }
    }
}

function toggleHideFromAll(movieId, event) {
    event.stopPropagation();
    const movie = appData.movies.find(m => m.id === movieId);
    if (!movie) return;

    // تبديل حالة الإخفاء
    movie.hideFromAll = !movie.hideFromAll;

    // تحديث الزر فوراً (استجابة بصرية فورية)
    const hideBtn = event.target;
    if (hideBtn) {
        if (movie.hideFromAll) {
            hideBtn.classList.add('active');
            hideBtn.textContent = '🚫';
            hideBtn.title = 'إظهار في جميع الأفلام';
        } else {
            hideBtn.classList.remove('active');
            hideBtn.textContent = '👁️';
            hideBtn.title = 'إخفاء من جميع الأفلام';
        }
    }

    // حفظ البيانات في الخلفية فوراً (non-blocking - بدون رسالة لتجنب أي تأخير)
    setTimeout(() => {
        saveData().catch(err => console.error('Error saving data:', err));
    }, 50);
}

function toggleFavorite(movieId, event) {
    event.stopPropagation();
    const movie = appData.movies.find(m => m.id === movieId);
    if (!movie) return;

    // Define favorite/selected categories
    const favoriteCategories = ['selected1', 'selected2', 'favorites1', 'favorites2', 'selected_r', 'selected_s', 'selected_x', 'thursday_night'];

    // If the movie is in a favorite/selected category, remove it from that category
    if (favoriteCategories.includes(movie.category)) {
        console.log(`Removing movie from favorite category: ${movie.category}`);
        appData.movies = appData.movies.filter(m => m.id !== movieId);
        saveData();
        updateCounters();
        displayMovies();
        alert('تم إزالة الفيلم من المفضلة');
        return;
    }

    // Otherwise, show dialog to add to a favorite category
    const generalMainSections = ['old_arabic', 'new_arabic', 'series', 'foreign1', 'foreign2', 'foreign3', 'franchises', 'indian', 'asian', 'horror', 'stars', 'various'];
    const r_sections = ['r1', 'r2'];
    const s_sections = ['s1', 's2'];
    const x_sections = ['x1', 'xsites'];
    let subsectionOptions = [];
    if (generalMainSections.includes(movie.category)) {
        subsectionOptions = [ { value: 'selected1', label: 'أفلام مختارة 1' }, { value: 'selected2', label: 'أفلام مختارة 2' }, { value: 'favorites1', label: 'المفضلة 1' }, { value: 'favorites2', label: 'المفضلة 2' } ];
    } else if (r_sections.includes(movie.category)) {
        subsectionOptions = [ { value: 'selected_r', label: 'أفلام مختارة R' }, { value: 'thursday_night', label: 'ليلة الخميس' } ];
    } else if (s_sections.includes(movie.category)) {
        subsectionOptions = [ { value: 'selected_s', label: 'أفلام مختارة S' }, { value: 'thursday_night', label: 'ليلة الخميس' } ];
    } else if (x_sections.includes(movie.category)) {
        subsectionOptions = [ { value: 'selected_x', label: 'أفلام مختارة X' }, { value: 'thursday_night', label: 'ليلة الخميس' } ];
    } else {
        movie.isFavorite = !movie.isFavorite;
        saveData();
        displayMovies();
        return;
    }
    const dialog = document.createElement('div');
    dialog.className = 'favorite-dialog';
    dialog.onclick = () => dialog.remove();
    dialog.innerHTML = `
        <div class="favorite-dialog-content" onclick="event.stopPropagation()">
            <h3>اختر القسم الفرعي لإضافة نسخة إليه</h3>
            <div class="subsection-options">${subsectionOptions.map(opt => `<button class="subsection-btn" data-value="${opt.value}">${opt.label}</button>`).join('')}</div>
            <button class="btn-cancel" onclick="this.closest('.favorite-dialog').remove()">إلغاء</button>
        </div>
    `;
    document.body.appendChild(dialog);
    dialog.querySelectorAll('.subsection-btn').forEach(btn => {
        btn.onclick = () => {
            const targetCategory = btn.dataset.value;
            const categoryLabel = btn.textContent;

            // 1. إزالة النافذة فوراً (استجابة بصرية فورية)
            dialog.remove();

            // 2. تحديث زر التفضيل فوراً (أصفر لامع مع نجمة حمراء)
            const favoriteBtn = event.target.closest('.movie-card')?.querySelector('.btn-favorite');
            if (favoriteBtn) {
                favoriteBtn.classList.add('active');
            }

            // 3. عرض رسالة نجاح فوراً
            showSuccessNotification(`✅ تمت إضافة الفيلم إلى قسم "${categoryLabel}"`);

            // 4. إضافة الفيلم للبيانات (عملية سريعة)
            const favoriteMovie = { ...movie, id: 'fav-' + Date.now(), category: targetCategory, isFavorite: true, dateAdded: new Date().toISOString() };
            appData.movies.push(favoriteMovie);
            movie.isFavorite = true;

            // 5. الانتقال للصفحة الرئيسية فوراً (بدون انتظار أي عملية)
            // استخدام setTimeout(0) لجعل المتصفح يحدث الواجهة أولاً
            setTimeout(() => {
                showSection('all');
            }, 0);

            // 6. حفظ البيانات في الخلفية (بعد الانتقال - non-blocking)
            setTimeout(() => {
                saveData().catch(err => console.error('Error saving data:', err));
            }, 100);
        };
    });
}

function openEditModal(movieId, event) {
    event.stopPropagation();
    const movie = appData.movies.find(m => m.id === movieId);
    if (!movie) return;
    document.getElementById('editMovieId').value = movie.id;
    document.getElementById('editMovieName').value = movie.title;
    document.getElementById('editMovieLink').value = movie.link;
    document.getElementById('editMovieImage').value = movie.imageUrl;
    const categorySelect = document.getElementById('editMovieCategory');
    populateCategorySelect(categorySelect, true);
    categorySelect.value = movie.category;

    // Set hideFromAll checkbox
    const hideFromAllCheckbox = document.getElementById('editMovieHideFromAll');
    if (hideFromAllCheckbox) {
        hideFromAllCheckbox.checked = movie.hideFromAll || false;
    }

    const editModal = document.getElementById('editModal');
    editModal.classList.remove('hidden');

    editModal.addEventListener('mousedown', function(e) {
        e.stopPropagation();
    });
}

function closeEditModal() {
    const editModal = document.getElementById('editModal');
    editModal.classList.add('hidden');
}

function saveMovieEdit() {
    const movieId = document.getElementById('editMovieId').value;
    const movie = appData.movies.find(m => m.id === movieId);
    if (movie) {
        // حفظ القيم القديمة للمقارنة
        const oldHideFromAll = movie.hideFromAll || false;

        // تحديث بيانات الفيلم
        movie.title = document.getElementById('editMovieName').value;
        movie.link = document.getElementById('editMovieLink').value;
        movie.imageUrl = document.getElementById('editMovieImage').value;
        movie.category = document.getElementById('editMovieCategory').value;
        movie.site = extractSiteName(movie.link);

        // Save hideFromAll status
        const hideFromAllCheckbox = document.getElementById('editMovieHideFromAll');
        if (hideFromAllCheckbox) {
            movie.hideFromAll = hideFromAllCheckbox.checked;
        }

        // 1. إغلاق النافذة فوراً (استجابة بصرية فورية)
        closeEditModal();

        // 2. عرض رسالة نجاح إذا تم تغيير حالة الإخفاء
        const newHideFromAll = movie.hideFromAll || false;
        if (oldHideFromAll !== newHideFromAll) {
            if (newHideFromAll) {
                showSuccessNotification('✅ تم إخفاء الفيلم من قسم "جميع الأفلام والمسلسلات"');
            } else {
                showSuccessNotification('✅ تم إظهار الفيلم في قسم "جميع الأفلام والمسلسلات"');
            }
        } else {
            showSuccessNotification('✅ تم حفظ التعديلات');
        }

        // 3. تحديث العرض فوراً (بدون انتظار)
        setTimeout(() => {
            displayMovies();
        }, 0);

        // 4. حفظ البيانات في الخلفية (non-blocking)
        setTimeout(() => {
            saveData().catch(err => console.error('Error saving data:', err));
            updateCounters();
        }, 100);
    }
}

function deleteMovie() {
    const movieId = document.getElementById('editMovieId').value;
    if (confirm('هل أنت متأكد من حذف هذا الفيلم؟')) {
        // 1. حذف الفيلم من البيانات
        appData.movies = appData.movies.filter(m => m.id !== movieId);

        // 2. إغلاق النافذة فوراً (استجابة بصرية فورية)
        closeEditModal();

        // 3. عرض رسالة نجاح
        showSuccessNotification('✅ تم حذف الفيلم بنجاح');

        // 4. تحديث العرض فوراً (بدون انتظار)
        setTimeout(() => {
            displayMovies();
        }, 0);

        // 5. حفظ البيانات في الخلفية (non-blocking)
        setTimeout(() => {
            saveData().catch(err => console.error('Error saving data:', err));
            updateCounters();
        }, 100);
    }
}

function updatePagination(totalItems) {
    const paginationContainer = document.getElementById('pagination');
    const pageNumbers = document.getElementById('pageNumbers');
    if (!paginationContainer || !pageNumbers) return;
    const totalPages = Math.ceil(totalItems / appData.itemsPerPage);
    pageNumbers.innerHTML = '';
    if (totalPages <= 1) {
        paginationContainer.classList.add('hidden');
        return;
    }
    paginationContainer.classList.remove('hidden');
    let startPage = Math.max(1, appData.currentPage - 4);
    let endPage = Math.min(totalPages, appData.currentPage + 5);
    if (endPage - startPage < 9) {
        if (startPage === 1) endPage = Math.min(totalPages, startPage + 9);
        else startPage = Math.max(1, endPage - 9);
    }
    for (let i = startPage; i <= endPage; i++) {
        const btn = document.createElement('button');
        btn.className = `btn-page ${i === appData.currentPage ? 'active' : ''}`;
        btn.textContent = i;
        btn.onclick = () => changePage(i);
        pageNumbers.appendChild(btn);
    }
    document.getElementById('prevPage').disabled = appData.currentPage === 1;
    document.getElementById('nextPage').disabled = appData.currentPage === totalPages;
    document.getElementById('lastPage').disabled = appData.currentPage === totalPages;
}

function changePage(direction) {
    const totalItems = appData.movies.filter(m => !(appData.settings.familyMode && privateCategories.includes(m.category)) && !m.hidden && (appData.currentSection === 'all' || m.category === appData.currentSection)).length;
    const totalPages = Math.ceil(totalItems / appData.itemsPerPage);
    if (direction === 'prev') appData.currentPage = Math.max(1, appData.currentPage - 1);
    else if (direction === 'next') appData.currentPage = Math.min(totalPages, appData.currentPage + 1);
    else if (direction === 'last') appData.currentPage = totalPages;
    else if (typeof direction === 'number') appData.currentPage = direction;
    displayMovies();

    const moviesContainer = document.getElementById('moviesContainer');
    const header = document.querySelector('.app-header');
    if (moviesContainer && header) {
        const headerHeight = header.offsetHeight;
        const containerTop = moviesContainer.getBoundingClientRect().top + window.pageYOffset;

        window.scrollTo({
            top: containerTop - headerHeight,
            behavior: 'smooth'
        });
    }
}

function changeZoom(delta) {
    appData.zoomLevel = Math.max(50, Math.min(500, appData.zoomLevel + delta));
    document.getElementById('zoomLevel').textContent = `${appData.zoomLevel}%`;
    document.documentElement.style.setProperty('--zoom-level', appData.zoomLevel / 100);
}

function setupZoomToggle() {
    const zoomToggle = document.getElementById('zoomToggle');
    const zoomControl = document.querySelector('.zoom-control');
    if(zoomToggle && zoomControl) zoomToggle.addEventListener('click', () => zoomControl.classList.toggle('visible'));
}

function toggleControlPanel() {
    const panel = document.getElementById('controlPanel');
    if (!panel.classList.contains('hidden')) {
        panel.classList.add('hidden');
        return;
    }

    const password = prompt('الرجاء إدخال كلمة مرور لوحة التحكم:');
    if (password === appData.settings.fullPassword) {
        panel.classList.remove('hidden');
        populateSelects(true);
        updateHiddenSitesList();
        updatePreferencesUI(); // تحديث واجهة التفضيلات

        window.activeControlPanel = panel;

        panel.addEventListener('mousedown', function(e) {
            e.stopPropagation();
        });

        const closePanelHandler = function(e) {
            if (panel.contains(e.target)) {
                return;
            }

            if (e.target.closest('.category-menu-btn')) {
                return;
            }

            panel.classList.add('hidden');
            document.removeEventListener('mousedown', closePanelHandler);
            window.activeControlPanel = null;
        };

        setTimeout(() => {
            document.addEventListener('mousedown', closePanelHandler);
        }, 100);

        switchTab('protection');
    } else if (password) {
        alert('كلمة المرور غير صحيحة');
    }
}

function switchTab(tabName, event) {
    if (event) {
        event.stopPropagation();
    }

    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach(pane => {
        pane.classList.remove('active');
        void pane.offsetWidth;
    });

    const clickedTab = document.querySelector(`.tab-btn[onclick*="switchTab('${tabName}')"]`);
    if (clickedTab) {
        clickedTab.classList.add('active');
    }

    const targetPane = document.getElementById(tabName + 'Tab');
    if (targetPane) {
        setTimeout(() => {
            targetPane.classList.add('active');

            if (tabName === 'manageSections') {
                populateSelects(true);
            } else if (tabName === 'manageSites') {
                filterSites();
            }
        }, 10);
    }

    return false;
}

function changePassword(type) {
    const input = document.getElementById(type === 'full' ? 'newFullPassword' : 'newFamilyPassword');
    const newPassword = input.value;
    if (!newPassword || newPassword.length < 4) return alert('الرجاء إدخال كلمة مرور جديدة (4 أحرف على الأقل)');
    appData.settings[type === 'full' ? 'fullPassword' : 'familyPassword'] = newPassword;
    saveData();
    alert('تم تغيير كلمة المرور بنجاح');
    input.value = '';
}

function toggleLoginPage() {
    appData.settings.loginPageEnabled = document.getElementById('loginPageToggle').checked;
    saveData();
}

async function switchToFamilyMode() {
    // This function only switches from full mode to family mode
    if (!appData.settings.familyMode) {
        appData.accessMode = 'family';
        appData.settings.familyMode = true;
        localStorage.setItem('app_login', JSON.stringify({ accessMode: 'family' }));
        localStorage.setItem('app_family_mode', 'true');

        saveData();

        // Update the UI
        const switchButton = document.getElementById('modeSwitchButton');
        const familyModeBtn = document.getElementById('familyModeBtn');

        document.body.classList.add('family-mode');
        hidePrivateSections();
        const titleElement = document.querySelector('.app-title');
        if (titleElement) {
            titleElement.style.background = 'none';
            titleElement.style.webkitTextFillColor = 'green';
            titleElement.style.color = 'green';
            titleElement.textContent = '🎬 بيت الافلامV3';
        }
        if (switchButton) {
            switchButton.textContent = 'تسجيل الدخول إلى الوضع الكامل';
        }
        if (familyModeBtn) {
            familyModeBtn.classList.add('hidden');
        }

        // Refresh the display
        displayMovies();
        updateCounters();
    }
}

async function switchMode() {
    const panel = document.getElementById('controlPanel');

    if (appData.settings.familyMode) {
        // Switch to full mode
        appData.accessMode = 'full';
        appData.settings.familyMode = false;
        localStorage.setItem('app_login', JSON.stringify({ accessMode: 'full' }));
        localStorage.setItem('app_family_mode', 'false');
    } else {
        // Switch to family mode
        appData.accessMode = 'family';
        appData.settings.familyMode = true;
        localStorage.setItem('app_login', JSON.stringify({ accessMode: 'family' }));
        localStorage.setItem('app_family_mode', 'true');
    }

    saveData();

    // Hide the control panel before re-initializing
    if (panel) {
        panel.classList.add('hidden');
    }

    // Update the UI without reloading
    const switchButton = document.getElementById('modeSwitchButton');
    const familyModeBtn = document.getElementById('familyModeBtn');

    if (appData.settings.familyMode) {
        document.body.classList.add('family-mode');
        hidePrivateSections();
        const titleElement = document.querySelector('.app-title');
        if (titleElement) {
            titleElement.style.background = 'none';
            titleElement.style.webkitTextFillColor = 'green';
            titleElement.style.color = 'green';
            titleElement.textContent = '🎬 بيت الافلامV3';
        }
        if (switchButton) {
            switchButton.textContent = 'تسجيل الدخول إلى الوضع الكامل';
        }
        if (familyModeBtn) {
            familyModeBtn.classList.add('hidden');
        }
    } else {
        document.body.classList.remove('family-mode');
        showPrivateSections();
        const titleElement = document.querySelector('.app-title');
        if (titleElement) {
            titleElement.style.background = 'none';
            titleElement.style.webkitTextFillColor = 'red';
            titleElement.style.color = 'red';
            titleElement.textContent = '🎬 بيت الافلامV3';
        }
        if (switchButton) {
            switchButton.textContent = 'تسجيل الدخول إلى الوضع العائلي';
        }
        if (familyModeBtn) {
            familyModeBtn.classList.remove('hidden');
        }
    }

    // Refresh the display
    displayMovies();
    updateCounters();
}

function exportAllData() {
    const dataToExport = { movies_info: appData.movies, settings: appData.settings, exportDate: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(dataToExport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `app_database_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
}

async function importAllData(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const data = JSON.parse(e.target.result);
            parseAndAddMovies(data.movies_info || data.movies || [], true);
            if (data.settings) appData.settings = { ...appData.settings, ...data.settings };
            saveData();
            updateCounters();
            displayMovies();
            alert(`اكتمل الاستيراد بنجاح.`);
        } catch (error) {
            alert('خطأ في قراءة الملف: ' + error.message);
        }
    };
    reader.readAsText(file);
}

function deleteAllData() {
    if (confirm('هل أنت متأكد من حذف جميع البيانات؟') && confirm('تأكيد نهائي: سيتم حذف جميع الأفلام والإعدادات!')) {
        appData.movies = [];
        appData.categoryTotalCounts = {};
        saveData();
        updateCounters();
        displayMovies();
        alert('تم حذف جميع البيانات');
    }
}

function setupDragAndDrop() {
    const quickAddLink = document.getElementById('quickAddLink');
    quickAddLink.addEventListener('dragover', e => { e.preventDefault(); quickAddLink.style.borderColor = 'var(--accent-primary)'; });
    quickAddLink.addEventListener('dragleave', () => quickAddLink.style.borderColor = '');
    quickAddLink.addEventListener('drop', e => {
        e.preventDefault();
        quickAddLink.style.borderColor = '';
        const text = e.dataTransfer.getData('text/plain');
        if (text && text.startsWith('http')) quickAddLink.value = text;
    });
}

function toggleCategoryDropdown(categoryId, event) {
    event.stopPropagation();
    const dropdown = document.getElementById(categoryId);

    document.querySelectorAll('.sections-dropdown').forEach(dd => {
        if (dd.id !== categoryId) dd.classList.add('hidden');
    });
    dropdown.classList.toggle('hidden');
    if (!dropdown.classList.contains('hidden')) {
        setTimeout(() => {
            dropdown.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 50);

        window.activeDropdown = dropdown;

        const clickOutsideHandler = (e) => {
            const controlPanel = window.activeControlPanel;
            if (controlPanel && !controlPanel.classList.contains('hidden') && controlPanel.contains(e.target)) {
                return;
            }

            if (e.target.closest('.category-menu-btn') && !e.target.closest('.category-menu-btn').getAttribute('onclick').includes(categoryId)) {
                return;
            }

            if (!dropdown.contains(e.target) && !e.target.closest('.category-menu-btn')) {
                dropdown.classList.add('hidden');
                document.removeEventListener('mousedown', clickOutsideHandler);
                window.activeDropdown = null;
            }
        };
        document.addEventListener('mousedown', clickOutsideHandler);
    }
}

function setupHeaderScrollBehavior() {
    const header = document.querySelector('.app-header');
    window.addEventListener('scroll', () => {
        const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
        header.style.transform = (scrollTop > 50) ? 'translateY(-100%)' : 'translateY(0)';
    });
}

function loadMoreResults() {
    const category = appData.currentSection;
    if (!category || category === 'all') return;

    console.log(`Loading more data for category: ${category}`);
    dataWorker.postMessage({ command: 'load-category', payload: category });

    const loadMoreBtn = document.getElementById('loadMoreBtn');
    if (loadMoreBtn) {
        loadMoreBtn.disabled = true;
        loadMoreBtn.textContent = 'جاري التحميل...';
    }
}

function updateLoadMoreButton() {
    const loadMoreContainer = document.getElementById('loadMoreContainer');
    const loadMoreBtn = document.getElementById('loadMoreBtn');
    const loadMoreCounter = document.getElementById('loadMoreCounter');
    const category = appData.currentSection;
    if (!loadMoreContainer || !loadMoreBtn || !loadMoreCounter) return;
    if (!category || category === 'all') {
        loadMoreContainer.style.display = 'none';
        return;
    }
    const currentCount = appData.movies.filter(m => m.category === category).length;
    const totalCount = appData.categoryTotalCounts[category] || 0;
    loadMoreCounter.textContent = `${currentCount}`;

    loadMoreContainer.style.display = 'flex';

    loadMoreBtn.disabled = false;
    loadMoreBtn.textContent = 'تحميل المزيد من البيانات';
}

function populateSelects(forControlPanel = false) {
    const allCategories = [
        { value: 'old_arabic', label: 'الأفلام العربية القديمة' }, { value: 'new_arabic', label: 'الأفلام العربية الجديدة' },
        { value: 'series', label: 'المسلسلات' }, { value: 'foreign1', label: 'الأفلام الأجنبية 1' },
        { value: 'foreign2', label: 'الأفلام الأجنبية 2' }, { value: 'foreign3', label: 'الأفلام الأجنبية 3' },
        { value: 'franchises', label: 'سلاسل الأفلام' }, { value: 'indian', label: 'الأفلام الهندية' },
        { value: 'asian', label: 'الأفلام الآسيوية' }, { value: 'horror', label: 'أفلام الرعب' },
        { value: 'stars', label: 'أفلام النجوم' }, { value: 'various', label: 'الأفلام المتنوعة' },
        { value: 'selected1', label: 'أفلام مختارة 1' }, { value: 'selected2', label: 'أفلام مختارة 2' },
        { value: 'favorites1', label: 'المفضلة 1' }, { value: 'favorites2', label: 'المفضلة 2' },
        { value: 'r1', label: 'أفلام R1' }, { value: 'r2', label: 'أفلام R2' },
        { value: 's1', label: 'أفلام S1' }, { value: 's2', label: 'أفلام S2' },
        { value: 'x1', label: 'أفلام X1' }, { value: 'xsites', label: 'X SITES' },
        { value: 'selected_r', label: 'أفلام مختارة R' }, { value: 'selected_s', label: 'أفلام مختارة S' },
        { value: 'selected_x', label: 'أفلام مختارة X' }, { value: 'thursday_night', label: 'ليلة الخميس' }
    ];

    let categories = appData.accessMode === 'full' ? allCategories : allCategories.filter(c => !privateCategories.includes(c.value));

    // Add 'all' section only for selectedSection (in control panel)
    if (forControlPanel) {
        categories = [{ value: 'all', label: 'جميع الأفلام والمسلسلات' }, ...categories];
    }

    const selects = forControlPanel
        ? ['bulkAddSection', 'manualMovieSection', 'selectedSection', 'targetSection', 'targetSectionForSite']
        : ['quickAddCategory'];

    selects.forEach(selectId => {
        const select = document.getElementById(selectId);
        if (select) {
            const currentValue = select.value;
            select.innerHTML = '<option value="">اختر القسم</option>';
            categories.forEach(cat => {
                const option = document.createElement('option');
                option.value = cat.value;
                option.textContent = cat.label;
                select.appendChild(option);
            });
            select.value = currentValue;
        }
    });

    if (forControlPanel) {
        filterSites();
        const siteSelect = document.getElementById('selectedSite');
        if (siteSelect && siteSelect.dataset.previousValue) {
            siteSelect.value = siteSelect.dataset.previousValue;
        }
        if (siteSelect) {
            siteSelect.dataset.previousValue = siteSelect.value;
        }
    }
}

function populateCategorySelect(select, includeSpecial = false) {
    const allCategories = [
        { value: 'old_arabic', label: 'الأفلام العربية القديمة' }, { value: 'new_arabic', label: 'الأفلام العربية الجديدة' },
        { value: 'series', label: 'المسلسلات' }, { value: 'foreign1', label: 'الأفلام الأجنبية 1' },
        { value: 'foreign2', label: 'الأفلام الأجنبية 2' }, { value: 'foreign3', label: 'الأفلام الأجنبية 3' },
        { value: 'franchises', label: 'سلاسل الأفلام' }, { value: 'indian', label: 'الأفلام الهندية' },
        { value: 'asian', label: 'الأفلام الآسيوية' }, { value: 'horror', label: 'أفلام الرعب' },
        { value: 'stars', label: 'أفلام النجوم' }, { value: 'various', label: 'الأفلام المتنوعة' },
        { value: 'selected1', label: 'أفلام مختارة 1' }, { value: 'selected2', label: 'أفلام مختارة 2' },
        { value: 'favorites1', label: 'المفضلة 1' }, { value: 'favorites2', label: 'المفضلة 2' }
    ];
    if (includeSpecial) {
         allCategories.push(
            { value: 'r1', label: 'أفلام R1' }, { value: 'r2', label: 'أفلام R2' },
            { value: 's1', label: 'أفلام S1' }, { value: 's2', label: 'أفلام S2' },
            { value: 'x1', label: 'أفلام X1' }, { value: 'xsites', label: 'X SITES' },
            { value: 'selected_r', label: 'أفلام مختارة R' }, { value: 'selected_s', label: 'أفلام مختارة S' },
            { value: 'selected_x', label: 'أفلام مختارة X' }, { value: 'thursday_night', label: 'ليلة الخميس' }
        );
    }
    select.innerHTML = '';
    allCategories.forEach(cat => {
        const option = document.createElement('option');
        option.value = cat.value;
        option.textContent = cat.label;
        select.appendChild(option);
    });
}

function getAllAvailableSections() {
    // Return all available sections except 'all' and 'sites'
    return [
        'old_arabic', 'new_arabic', 'series', 'foreign1', 'foreign2', 'foreign3',
        'franchises', 'indian', 'asian', 'horror', 'stars', 'various',
        'selected1', 'selected2', 'favorites1', 'favorites2',
        'r1', 'r2', 's1', 's2', 'x1', 'xsites',
        'selected_r', 'selected_s', 'selected_x', 'thursday_night'
    ];
}

function showAllSectionsCheckboxes() {
    const section = document.getElementById('selectedSection').value;
    if (section !== 'all') {
        document.getElementById('allSectionsCheckboxesContainer').innerHTML = '';
        return;
    }

    const allSections = getAllAvailableSections();
    const categoryLabels = {
        'old_arabic': 'الأفلام العربية القديمة',
        'new_arabic': 'الأفلام العربية الجديدة',
        'series': 'المسلسلات',
        'foreign1': 'الأفلام الأجنبية 1',
        'foreign2': 'الأفلام الأجنبية 2',
        'foreign3': 'الأفلام الأجنبية 3',
        'franchises': 'سلاسل الأفلام',
        'indian': 'الأفلام الهندية',
        'asian': 'الأفلام الآسيوية',
        'horror': 'أفلام الرعب',
        'stars': 'أفلام النجوم',
        'various': 'الأفلام المتنوعة',
        'selected1': 'أفلام مختارة 1',
        'selected2': 'أفلام مختارة 2',
        'favorites1': 'المفضلة 1',
        'favorites2': 'المفضلة 2',
        'r1': 'أفلام R1',
        'r2': 'أفلام R2',
        's1': 'أفلام S1',
        's2': 'أفلام S2',
        'x1': 'أفلام X1',
        'xsites': 'X SITES',
        'selected_r': 'أفلام مختارة R',
        'selected_s': 'أفلام مختارة S',
        'selected_x': 'أفلام مختارة X',
        'thursday_night': 'ليلة الخميس'
    };

    const container = document.getElementById('allSectionsCheckboxesContainer');
    container.innerHTML = '<h4>اختر الأقسام المسموح بعرضها في "جميع الأفلام والمسلسلات":</h4>';

    const checkboxesDiv = document.createElement('div');
    checkboxesDiv.style.cssText = 'display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin: 10px 0;';

    allSections.forEach(sectionValue => {
        const label = categoryLabels[sectionValue] || sectionValue;
        const isAllowed = appData.allowedSections.includes(sectionValue);

        const checkboxLabel = document.createElement('label');
        checkboxLabel.style.cssText = 'display: flex; align-items: center; gap: 8px; cursor: pointer;';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.value = sectionValue;
        checkbox.checked = isAllowed;
        checkbox.style.cssText = 'cursor: pointer; width: 18px; height: 18px;';

        const labelText = document.createElement('span');
        labelText.textContent = label;

        checkboxLabel.appendChild(checkbox);
        checkboxLabel.appendChild(labelText);
        checkboxesDiv.appendChild(checkboxLabel);
    });

    container.appendChild(checkboxesDiv);

    // Add save button
    const saveBtn = document.createElement('button');
    saveBtn.textContent = 'حفظ الأقسام المختارة';
    saveBtn.className = 'btn-primary';
    saveBtn.onclick = saveAllowedSections;
    container.appendChild(saveBtn);
}

function saveAllowedSections() {
    const checkboxes = document.querySelectorAll('#allSectionsCheckboxesContainer input[type="checkbox"]');
    const selectedSections = [];

    checkboxes.forEach(checkbox => {
        if (checkbox.checked) {
            selectedSections.push(checkbox.value);
        }
    });

    if (selectedSections.length === 0) {
        alert('الرجاء اختيار قسم واحد على الأقل');
        return;
    }

    appData.allowedSections = selectedSections;

    // حفظ في localStorage (للتوافق مع الإصدارات القديمة)
    localStorage.setItem('app_allowed_sections', JSON.stringify(selectedSections));

    // حفظ في configManager (للحفظ في config.json)
    configManager.updateSetting('allowedSections', selectedSections);

    saveData();
    alert('تم حفظ الأقسام المختارة بنجاح');
    displayMovies();
}

function showBlockedSitesCheckboxes() {
    // Get all unique sites from movies
    const allSites = [...new Set(appData.movies.map(m => m.site))].filter(site => site && site !== 'unknown').sort();

    const container = document.getElementById('blockedSitesCheckboxesContainer');
    if (!container) return;

    container.innerHTML = '<h4>اختر المواقع الممنوعة من العرض في "جميع الأفلام والمسلسلات":</h4>';

    // Add search input
    const searchDiv = document.createElement('div');
    searchDiv.style.cssText = 'margin: 10px 0;';

    const searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.placeholder = 'ابحث عن موقع...';
    searchInput.className = 'input-field';
    searchInput.id = 'blockedSitesSearch';
    searchInput.style.cssText = 'width: 100%; padding: 8px; margin-bottom: 10px;';

    searchInput.addEventListener('input', function() {
        filterBlockedSitesCheckboxes(this.value);
    });

    searchDiv.appendChild(searchInput);
    container.appendChild(searchDiv);

    // Create checkboxes container
    const checkboxesDiv = document.createElement('div');
    checkboxesDiv.id = 'blockedSitesCheckboxesDiv';
    checkboxesDiv.style.cssText = 'display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin: 10px 0; max-height: 300px; overflow-y: auto;';

    allSites.forEach(site => {
        const isBlocked = appData.blockedSites.includes(site);

        const checkboxLabel = document.createElement('label');
        checkboxLabel.className = 'site-checkbox-label';
        checkboxLabel.style.cssText = 'display: flex; align-items: center; gap: 8px; cursor: pointer;';
        checkboxLabel.setAttribute('data-site', site);

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.value = site;
        checkbox.checked = isBlocked;
        checkbox.style.cssText = 'cursor: pointer; width: 18px; height: 18px;';

        const labelText = document.createElement('span');
        labelText.textContent = site;

        checkboxLabel.appendChild(checkbox);
        checkboxLabel.appendChild(labelText);
        checkboxesDiv.appendChild(checkboxLabel);
    });

    container.appendChild(checkboxesDiv);

    // Add save button
    const saveBtn = document.createElement('button');
    saveBtn.textContent = 'حفظ المواقع الممنوعة';
    saveBtn.className = 'btn-primary';
    saveBtn.style.cssText = 'margin-top: 10px; width: 100%;';
    saveBtn.onclick = saveBlockedSites;
    container.appendChild(saveBtn);
}

function filterBlockedSitesCheckboxes(searchTerm) {
    const labels = document.querySelectorAll('.site-checkbox-label');
    const term = searchTerm.toLowerCase();

    labels.forEach(label => {
        const site = label.getAttribute('data-site');
        if (site.toLowerCase().includes(term)) {
            label.style.display = 'flex';
        } else {
            label.style.display = 'none';
        }
    });
}

function saveBlockedSites() {
    const checkboxes = document.querySelectorAll('#blockedSitesCheckboxesDiv input[type="checkbox"]');
    const blockedSites = [];

    checkboxes.forEach(checkbox => {
        if (checkbox.checked) {
            blockedSites.push(checkbox.value);
        }
    });

    appData.blockedSites = blockedSites;

    // حفظ في localStorage (للتوافق مع الإصدارات القديمة)
    localStorage.setItem('app_blocked_sites', JSON.stringify(blockedSites));

    // حفظ في configManager (للحفظ في config.json)
    configManager.updateSetting('blockedSites', blockedSites);

    saveData();
    alert('تم حفظ المواقع الممنوعة بنجاح');
    displayMovies();
}

function showSectionInfo() {
    const section = document.getElementById('selectedSection').value;
    const sectionInfoEl = document.getElementById('sectionInfo');
    if (!section) {
        sectionInfoEl.textContent = '';
        document.getElementById('allSectionsCheckboxesContainer').innerHTML = '';
        const blockedSitesContainer = document.getElementById('blockedSitesCheckboxesContainer');
        if (blockedSitesContainer) blockedSitesContainer.innerHTML = '';
        return;
    }

    // If 'all' section is selected, show checkboxes for allowed sections and blocked sites
    if (section === 'all') {
        showAllSectionsCheckboxes();
        showBlockedSitesCheckboxes();
        return;
    }

    const count = appData.movies.filter(m => m.category === section && !m.hidden).length;
    const totalCount = appData.categoryTotalCounts[section] || 0;
    sectionInfoEl.textContent = `يحتوي هذا القسم على ${count} فيلم (من أصل ${totalCount} فيلم)`;
    document.getElementById('allSectionsCheckboxesContainer').innerHTML = '';
    const blockedSitesContainer = document.getElementById('blockedSitesCheckboxesContainer');
    if (blockedSitesContainer) blockedSitesContainer.innerHTML = '';
}

function moveMovies() {
    const fromSection = document.getElementById('selectedSection').value;
    const toSection = document.getElementById('targetSection').value;
    if (!fromSection || !toSection || fromSection === toSection) return alert('الرجاء اختيار قسم مصدر وقسم هدف مختلفين');

    let count = 0;
    appData.movies.forEach(movie => {
        if (movie.category === fromSection) {
            movie.category = toSection;
            count++;
        }
    });

    if (count === 0) {
        return alert(`لا توجد أفلام محملة في قسم ${fromSection} لنقلها.`);
    }

    if (appData.categoryTotalCounts[fromSection] !== undefined) {
        appData.categoryTotalCounts[toSection] = (appData.categoryTotalCounts[toSection] || 0) + count;
        appData.categoryTotalCounts[fromSection] -= count;
        if (appData.categoryTotalCounts[fromSection] < 0) appData.categoryTotalCounts[fromSection] = 0;
    }

    saveData();
    updateCounters();
    showSectionInfo();
    displayMovies();
    alert(`تم نقل ${count} فيلم من قسم ${fromSection} إلى قسم ${toSection}`);
}

function deleteSectionMovies() {
    const section = document.getElementById('selectedSection').value;
    if (!section) return alert('الرجاء اختيار القسم');
    if (confirm(`هل أنت متأكد من حذف جميع الأفلام في قسم ${section}؟`)) {
        appData.movies = appData.movies.filter(m => m.category !== section);

        if (appData.categoryTotalCounts.hasOwnProperty(section)) {
            appData.categoryTotalCounts[section] = 0;
        }

        saveData();
        updateCounters();
        showSectionInfo();
        displayMovies();
        alert('تم حذف الأفلام بنجاح');
    }
}

function exportSection() {
    const section = document.getElementById('selectedSection').value;
    if (!section) return alert('الرجاء اختيار القسم');
    const movies = appData.movies.filter(m => m.category === section);
    const dataToExport = { movies_info: movies };
    const blob = new Blob([JSON.stringify(dataToExport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `section_${section}_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
}

function importSection(event) {
    const file = event.target.files[0];
    const section = document.getElementById('selectedSection').value;
    if (!file || !section) return alert('الرجاء اختيار الملف والقسم');
    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const data = JSON.parse(e.target.result);
            const movies = data.movies_info || [];
            let addedCount = 0;
            movies.forEach(movie => {
                const movieLink = movie.movies_href || '#';
                if (!isDuplicateMovie(movieLink, section)) {
                    movie.category = section;
                    appData.movies.push(movie);
                    addedCount++;
                }
            });
            saveData();
            updateCounters();
            displayMovies();
            alert(`تم استيراد ${addedCount} فيلم (تم تجاهل ${movies.length - addedCount} فيلم مكرر)`);
        } catch (error) {
            alert('خطأ في قراءة الملف');
        }
    };
    reader.readAsText(file);
}

function cleanTitles() {
    const words = document.getElementById('wordsToRemove').value.split(',').map(w => w.trim()).filter(w => w);
    const section = document.getElementById('selectedSection').value;
    if (!section || words.length === 0) return alert('الرجاء اختيار القسم وإدخال الكلمات المراد حذفها');
    let count = 0;
    appData.movies.forEach(movie => {
        if (movie.category === section) {
            let originalTitle = movie.title;
            words.forEach(word => {
                movie.title = movie.title.replace(new RegExp(word, 'gi'), '').trim();
            });
            if (originalTitle !== movie.title) count++;
        }
    });
    saveData();
    displayMovies();
    alert(`تم تنظيف عناوين ${count} فيلم`);
}

function showSiteInfo() {
    const site = document.getElementById('selectedSite').value;
    const siteInfoEl = document.getElementById('siteInfo');
    if (!site) {
        siteInfoEl.innerHTML = '';
        return;
    }
    const movies = appData.movies.filter(m => m.site === site && !m.hidden);
    const sections = [...new Set(movies.map(m => m.category))];
    const categoryLabels = {
        'old_arabic': 'الأفلام العربية القديمة',
        'new_arabic': 'الأفلام العربية الجديدة',
        'series': 'المسلسلات',
        'foreign1': 'الأفلام الأجنبية 1',
        'foreign2': 'الأفلام الأجنبية 2',
        'foreign3': 'الأفلام الأجنبية 3',
        'franchises': 'سلاسل الأفلام',
        'indian': 'الأفلام الهندية',
        'asian': 'الأفلام الآسيوية',
        'horror': 'أفلام الرعب',
        'stars': 'أفلام النجوم',
        'various': 'الأفلام المتنوعة',
        'selected1': 'أفلام مختارة 1',
        'selected2': 'أفلام مختارة 2',
        'favorites1': 'المفضلة 1',
        'favorites2': 'المفضلة 2',
        'r1': 'أفلام R1',
        'r2': 'أفلام R2',
        's1': 'أفلام S1',
        's2': 'أفلام S2',
        'x1': 'أفلام X1',
        'xsites': 'X SITES',
        'selected_r': 'أفلام مختارة R',
        'selected_s': 'أفلام مختارة S',
        'selected_x': 'أفلام مختارة X',
        'thursday_night': 'ليلة الخميس'
    };

    const sectionNames = sections.map(section => categoryLabels[section] || section).join(', ');
    siteInfoEl.innerHTML = `يحتوي هذا الموقع على ${movies.length} فيلم<br>موجود في الأقسام: ${sectionNames || 'لا يوجد'}`;
}

function filterSites() {
    const searchInput = document.getElementById('siteSearchInput').value.toLowerCase().trim();
    const siteSelect = document.getElementById('selectedSite');
    const allSites = [...new Set(appData.movies.map(m => m.site))].sort();

    siteSelect.innerHTML = '<option value="">اختر الموقع</option>';

    const filteredSites = searchInput
        ? allSites.filter(site => site.toLowerCase().includes(searchInput))
        : allSites;

    filteredSites.forEach(site => {
        const option = document.createElement('option');
        option.value = site;
        option.textContent = site;
        siteSelect.appendChild(option);
    });

    if (filteredSites.length === 1) {
        siteSelect.value = filteredSites[0];
        showSiteInfo();
    }
}

function hideSiteMovies() {
    const site = document.getElementById('selectedSite').value;
    if (!site) return;
    appData.movies.forEach(movie => { if (movie.site === site) movie.hidden = true; });
    saveData();
    updateCounters();
    displayMovies();
    updateHiddenSitesList();
    alert('تم إخفاء أفلام الموقع');
}

function showSiteMovies() {
    const site = document.getElementById('selectedSite').value;
    if (!site) return;
    appData.movies.forEach(movie => { if (movie.site === site) movie.hidden = false; });
    saveData();
    updateCounters();
    displayMovies();
    updateHiddenSitesList();
    alert('تم إظهار أفلام الموقع');
}

function deleteSiteMovies() {
    const site = document.getElementById('selectedSite').value;
    if (!site) return;
    if (confirm(`هل أنت متأكد من حذف جميع أفلام ${site}؟`)) {
        appData.movies = appData.movies.filter(m => m.site !== site);
        saveData();
        updateCounters();
        displayMovies();
        populateSelects(true);
        alert('تم حذف أفلام الموقع');
    }
}

function moveSiteMovies() {
    const site = document.getElementById('selectedSite').value;
    const toSection = document.getElementById('targetSectionForSite').value;
    if (!site || !toSection) return alert('الرجاء اختيار الموقع والقسم الهدف');
    let count = 0;
    appData.movies.forEach(movie => {
        if (movie.site === site) {
            movie.category = toSection;
            count++;
        }
    });
    saveData();
    updateCounters();
    displayMovies();
    alert(`تم نقل ${count} فيلم`);
}

function updateHiddenSitesList() {
    const hiddenSites = [...new Set(appData.movies.filter(m => m.hidden).map(m => m.site))];
    const container = document.getElementById('hiddenSitesList');
    container.innerHTML = '';
    hiddenSites.forEach(site => {
        const siteDiv = document.createElement('div');
        siteDiv.className = 'hidden-site-item';
        const movies = appData.movies.filter(m => m.site === site && m.hidden).slice(0, 5);
        const buttons = movies.map((movie, i) => `<button onclick="window.open('${movie.link}', '_blank')" class="btn-secondary">▶ ${i + 1}</button>`).join('');
        siteDiv.innerHTML = `<strong>${site}</strong> (${appData.movies.filter(m => m.site === site && m.hidden).length} فيلم)<div class="test-buttons">${buttons}</div>`;
        container.appendChild(siteDiv);
    });
}

function restoreAllHidden() {
    appData.movies.forEach(movie => { movie.hidden = false; });
    saveData();
    updateCounters();
    displayMovies();
    updateHiddenSitesList();
    alert('تم استعادة جميع الأفلام المخفية');
}

function exportSubsections(type) {
    const subsections = type === 'general' ? ['selected1', 'selected2', 'favorites1', 'favorites2'] : ['selected_r', 'selected_s', 'selected_x', 'thursday_night'];
    const movies = appData.movies.filter(m => subsections.includes(m.category));
    const dataToExport = { movies_info: movies };
    const blob = new Blob([JSON.stringify(dataToExport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `subsections_${type}_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
}

function importSubsections(type, event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const data = JSON.parse(e.target.result);
            const movies = data.movies_info || [];
            parseAndAddMovies(movies);
            saveData();
            updateCounters();
            displayMovies();
            alert(`اكتمل استيراد الأقسام الفرعية.`);
        } catch (error) {
            alert('خطأ في قراءة الملف');
        }
    };
    reader.readAsText(file);
}

async function bulkAddMovies() {
    const files = document.getElementById('bulkAddFile').files;
    const section = document.getElementById('bulkAddSection').value;
    if (files.length === 0 || !section) return alert('الرجاء اختيار ملف JSON (أو عدة ملفات) والقسم');
    let totalAdded = 0;
    for (let file of files) {
        const reader = new FileReader();
        await new Promise((resolve) => {
            reader.onload = (e) => {
                try {
                    const data = JSON.parse(e.target.result);
                    const movies = data.movies_info || data.movies || data.series_info || [];
                    movies.forEach(movie => {
                        const movieLink = movie.href || movie.movies_href || movie.series_href || '#';
                        if (!isDuplicateMovie(movieLink, section)) {
                            const movieData = { id: movie.id || movie.movies_id || `movie_${Date.now()}_${Math.random()}`.replace('.',''), title: movie.name || movie.movies_name || movie.series_name || 'بدون عنوان', imageUrl: movie.img || movie.movies_img || movie.series_img || 'public/placeholder.svg', link: movieLink, category: section, hidden: false, site: extractSiteName(movieLink), dateAdded: new Date().toISOString(), isFavorite: false };
                            appData.movies.push(movieData);
                            totalAdded++;
                        }
                    });
                } catch (error) {
                    console.error('خطأ في قراءة الملف:', file.name, error);
                }
                resolve();
            };
            reader.readAsText(file);
        });
    }
    saveData();
    updateCounters();
    displayMovies();
    alert(`تم إضافة ${totalAdded} فيلم من ${files.length} ملف بنجاح`);
}

function manualAddMovie() {
    const name = document.getElementById('manualMovieName').value.trim();
    const link = document.getElementById('manualMovieLink').value.trim();
    const image = document.getElementById('manualMovieImage').value.trim();
    const section = document.getElementById('manualMovieSection').value;
    if (!name || !link || !section) return alert('الرجاء ملء جميع الحقول المطلوبة');
    if (isDuplicateMovie(link, section)) return alert('هذا الفيلم موجود بالفعل في هذا القسم');
    appData.movies.push({ id: `movie_${Date.now()}`, title: name, imageUrl: image || 'public/placeholder.svg', link, category: section, hidden: false, site: extractSiteName(link), dateAdded: new Date().toISOString(), isFavorite: false });
    saveData();
    updateCounters();
    displayMovies();
    document.getElementById('manualMovieName').value = '';
    document.getElementById('manualMovieLink').value = '';
    document.getElementById('manualMovieImage').value = '';
    alert('تم إضافة الفيلم بنجاح');
}

// --- Config Management Functions ---

/**
 * تصدير الإعدادات الحالية
 */
function exportCurrentConfig() {
    if (!configManagerInstance) {
        alert('❌ نظام الإعدادات غير جاهز');
        return;
    }

    saveCurrentConfig(); // حفظ الإعدادات الحالية أولاً
    const success = configManagerInstance.exportConfig(configManagerInstance.getAllConfig());

    if (success) {
        alert('✅ تم تصدير الإعدادات بنجاح!\n\nيمكنك استيراد هذا الملف لاحقاً لاستعادة إعداداتك.');
    }
}

/**
 * تنزيل ملف config.json
 */
function downloadConfigTemplate() {
    if (!configManagerInstance) {
        alert('❌ نظام الإعدادات غير جاهز');
        return;
    }

    saveCurrentConfig(); // حفظ الإعدادات الحالية أولاً
    configManagerInstance.downloadConfigTemplate();
}

/**
 * فتح نافذة اختيار ملف لاستيراد الإعدادات
 */
function importConfigFile() {
    const fileInput = document.getElementById('configFileInput');
    if (fileInput) {
        fileInput.click();
    }
}

/**
 * معالجة استيراد ملف الإعدادات
 */
async function handleConfigFileImport(event) {
    const file = event.target.files[0];
    if (!file) return;

    if (!configManagerInstance) {
        alert('❌ نظام الإعدادات غير جاهز');
        return;
    }

    try {
        const config = await configManagerInstance.importConfig(file);

        // تطبيق الإعدادات المستوردة
        applyConfigToAppData();

        // إعادة تحميل الواجهة
        await saveData();
        updateCounters();
        displayMovies();
        populateSelects();

        // تحديث حقول التفضيلات في لوحة التحكم
        updatePreferencesUI();

        alert('✅ تم استيراد الإعدادات بنجاح!\n\nتم تطبيق الإعدادات الجديدة.');

        // إعادة تحميل الصفحة للتأكد من تطبيق جميع الإعدادات
        if (confirm('هل تريد إعادة تحميل الصفحة لتطبيق جميع الإعدادات؟')) {
            location.reload();
        }
    } catch (error) {
        console.error('Error importing config:', error);
        alert('❌ حدث خطأ أثناء استيراد الإعدادات\n\nتأكد من أن الملف صحيح.');
    }

    // إعادة تعيين input
    event.target.value = '';
}

/**
 * إعادة تعيين الإعدادات للافتراضية
 */
function resetConfigToDefaults() {
    if (!configManagerInstance) {
        alert('❌ نظام الإعدادات غير جاهز');
        return;
    }

    if (!confirm('هل أنت متأكد من إعادة تعيين جميع الإعدادات للقيم الافتراضية؟\n\nسيتم فقدان جميع تخصيصاتك!')) {
        return;
    }

    const config = configManagerInstance.resetToDefaults();
    applyConfigToAppData();

    // تحديث الواجهة
    updatePreferencesUI();
    updateCounters();
    displayMovies();

    alert('✅ تم إعادة تعيين الإعدادات للقيم الافتراضية');

    // إعادة تحميل الصفحة
    if (confirm('هل تريد إعادة تحميل الصفحة؟')) {
        location.reload();
    }
}

/**
 * حفظ التفضيلات من لوحة التحكم
 */
function savePreferences() {
    // جمع القيم من الحقول
    const zoomLevel = parseInt(document.getElementById('defaultZoomLevel')?.value || 100);
    const itemsPerPage = parseInt(document.getElementById('defaultItemsPerPage')?.value || 100);
    const defaultSection = document.getElementById('defaultSection')?.value || 'all';
    const cocktailMode = document.getElementById('defaultCocktailMode')?.checked || false;

    // تحديث appData
    appData.zoomLevel = zoomLevel;
    appData.itemsPerPage = itemsPerPage;

    // حفظ في ConfigManager
    if (configManagerInstance) {
        configManagerInstance.updateSetting('preferences.zoomLevel', zoomLevel);
        configManagerInstance.updateSetting('preferences.itemsPerPage', itemsPerPage);
        configManagerInstance.updateSetting('preferences.defaultSection', defaultSection);
        configManagerInstance.updateSetting('preferences.cocktailMode', cocktailMode);
    }

    // حفظ في التخزين
    saveData();

    alert('✅ تم حفظ التفضيلات بنجاح!');
}

/**
 * تطبيق التفضيلات فوراً
 */
function applyPreferencesNow() {
    savePreferences();

    // تطبيق التكبير
    const zoomLevel = parseInt(document.getElementById('defaultZoomLevel')?.value || 100);
    appData.zoomLevel = zoomLevel;
    document.getElementById('zoomLevel').textContent = `${zoomLevel}%`;
    document.documentElement.style.setProperty('--zoom-level', zoomLevel / 100);

    // تطبيق عدد الأفلام
    const itemsPerPage = parseInt(document.getElementById('defaultItemsPerPage')?.value || 100);
    appData.itemsPerPage = itemsPerPage;

    // إعادة عرض الأفلام
    appData.currentPage = 1;
    displayMovies();

    alert('✅ تم تطبيق التفضيلات!');
}

/**
 * تحديث واجهة التفضيلات من الإعدادات الحالية
 */
function updatePreferencesUI() {
    // تحديث حقل التكبير
    const zoomInput = document.getElementById('defaultZoomLevel');
    if (zoomInput) {
        zoomInput.value = appData.zoomLevel || 100;
        updateZoomPreview(zoomInput.value);
    }

    // تحديث عدد الأفلام
    const itemsInput = document.getElementById('defaultItemsPerPage');
    if (itemsInput) {
        itemsInput.value = appData.itemsPerPage || 100;
    }

    // تحديث القسم الافتراضي
    const sectionInput = document.getElementById('defaultSection');
    if (sectionInput && configManagerInstance) {
        sectionInput.value = configManagerInstance.getSetting('preferences.defaultSection', 'all');
    }

    // تحديث وضع الكوكتيل
    const cocktailInput = document.getElementById('defaultCocktailMode');
    if (cocktailInput && configManagerInstance) {
        cocktailInput.checked = configManagerInstance.getSetting('preferences.cocktailMode', false);
    }
}

/**
 * تحديث معاينة التكبير
 */
function updateZoomPreview(value) {
    const preview = document.getElementById('zoomPreview');
    if (preview) {
        preview.textContent = value + '%';
    }
}
