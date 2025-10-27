/**
 * مدير الإعدادات - بيت الأفلام V3
 * يدير تحميل وحفظ الإعدادات من/إلى ملف config.json
 */

class ConfigManager {
    constructor() {
        this.defaultConfig = null;
        this.currentConfig = null;
        this.configLoaded = false;
    }

    /**
     * تحميل الإعدادات من config.json
     */
    async loadConfigFromFile() {
        try {
            console.log('🔧 ConfigManager: Loading config.json...');
            const response = await fetch('config.json');
            
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            
            const config = await response.json();
            this.defaultConfig = config;
            this.currentConfig = JSON.parse(JSON.stringify(config)); // Deep copy
            this.configLoaded = true;
            
            console.log('✅ ConfigManager: config.json loaded successfully');
            console.log('📋 Config:', config);
            
            return config;
        } catch (error) {
            console.warn('⚠️ ConfigManager: Could not load config.json:', error.message);
            console.log('📋 Using built-in default config');
            
            // الإعدادات الافتراضية المدمجة (في حالة عدم وجود config.json)
            this.defaultConfig = this.getBuiltInDefaults();
            this.currentConfig = JSON.parse(JSON.stringify(this.defaultConfig));
            this.configLoaded = true;
            
            return this.defaultConfig;
        }
    }

    /**
     * الإعدادات الافتراضية المدمجة
     */
    getBuiltInDefaults() {
        return {
            settings: {
                fullPassword: '5555',
                familyPassword: '565999',
                loginPageEnabled: true,
                familyMode: false
            },
            preferences: {
                zoomLevel: 100,
                itemsPerPage: 100,
                defaultSection: 'all',
                cocktailMode: true,
                defaultSortBy: 'cocktail'
            },
            allowedSections: [
                'old_arabic', 'new_arabic', 'series', 'foreign1', 'foreign2', 'foreign3',
                'franchises', 'indian', 'asian', 'horror', 'stars', 'various',
                'selected1', 'selected2'
            ],
            blockedSites: [],
            display: {
                showHiddenMovies: false,
                showPrivateCategories: false,
                autoLoadOnStartup: true,
                checkUpdatesOnStartup: true
            },
            advanced: {
                updateCheckDelay: 3000,
                workerFetchDelay: 100,
                batchSize: 100,
                enableDebugLogs: false
            }
        };
    }

    /**
     * دمج الإعدادات من مصادر متعددة
     * الأولوية: localStorage > config.json > defaults
     */
    mergeConfigs(fileConfig, localStorageConfig) {
        const merged = JSON.parse(JSON.stringify(fileConfig)); // Deep copy
        
        // دمج الإعدادات من localStorage (لها الأولوية)
        if (localStorageConfig) {
            if (localStorageConfig.settings) {
                merged.settings = { ...merged.settings, ...localStorageConfig.settings };
            }
            if (localStorageConfig.preferences) {
                merged.preferences = { ...merged.preferences, ...localStorageConfig.preferences };
            }
            if (localStorageConfig.allowedSections) {
                merged.allowedSections = localStorageConfig.allowedSections;
            }
            if (localStorageConfig.blockedSites) {
                merged.blockedSites = localStorageConfig.blockedSites;
            }
            if (localStorageConfig.display) {
                merged.display = { ...merged.display, ...localStorageConfig.display };
            }
        }
        
        return merged;
    }

    /**
     * تحميل الإعدادات من localStorage
     */
    loadFromLocalStorage() {
        try {
            const stored = localStorage.getItem('app_config');
            if (stored) {
                const config = JSON.parse(stored);
                console.log('✅ ConfigManager: Loaded config from localStorage');
                return config;
            }
        } catch (error) {
            console.warn('⚠️ ConfigManager: Error loading from localStorage:', error);
        }
        return null;
    }

    /**
     * حفظ الإعدادات في localStorage
     */
    saveToLocalStorage(config) {
        try {
            localStorage.setItem('app_config', JSON.stringify(config));
            console.log('✅ ConfigManager: Saved config to localStorage');
            return true;
        } catch (error) {
            console.error('❌ ConfigManager: Error saving to localStorage:', error);
            return false;
        }
    }

    /**
     * تصدير الإعدادات الحالية إلى ملف
     */
    exportConfig(config) {
        try {
            const exportData = {
                ...config,
                _version: '3.0.0',
                _lastModified: new Date().toISOString(),
                _comment: 'ملف الإعدادات المُصدّر - بيت الأفلام V3',
                _instructions: 'يمكنك استيراد هذا الملف لاستعادة إعداداتك'
            };
            
            const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `config_${new Date().toISOString().split('T')[0]}.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            
            console.log('✅ ConfigManager: Config exported successfully');
            return true;
        } catch (error) {
            console.error('❌ ConfigManager: Error exporting config:', error);
            return false;
        }
    }

    /**
     * استيراد الإعدادات من ملف
     */
    async importConfig(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            
            reader.onload = (e) => {
                try {
                    const config = JSON.parse(e.target.result);
                    
                    // التحقق من صحة البنية
                    if (!config.settings || !config.preferences) {
                        throw new Error('Invalid config file structure');
                    }
                    
                    this.currentConfig = config;
                    this.saveToLocalStorage(config);
                    
                    console.log('✅ ConfigManager: Config imported successfully');
                    resolve(config);
                } catch (error) {
                    console.error('❌ ConfigManager: Error importing config:', error);
                    reject(error);
                }
            };
            
            reader.onerror = () => {
                reject(new Error('Error reading file'));
            };
            
            reader.readAsText(file);
        });
    }

    /**
     * إعادة تعيين الإعدادات إلى الافتراضية
     */
    resetToDefaults() {
        this.currentConfig = JSON.parse(JSON.stringify(this.defaultConfig));
        this.saveToLocalStorage(this.currentConfig);
        console.log('✅ ConfigManager: Reset to default config');
        return this.currentConfig;
    }

    /**
     * تحديث إعداد معين
     */
    updateSetting(path, value) {
        try {
            const keys = path.split('.');
            let obj = this.currentConfig;
            
            for (let i = 0; i < keys.length - 1; i++) {
                if (!obj[keys[i]]) {
                    obj[keys[i]] = {};
                }
                obj = obj[keys[i]];
            }
            
            obj[keys[keys.length - 1]] = value;
            this.saveToLocalStorage(this.currentConfig);
            
            console.log(`✅ ConfigManager: Updated ${path} = ${value}`);
            return true;
        } catch (error) {
            console.error('❌ ConfigManager: Error updating setting:', error);
            return false;
        }
    }

    /**
     * الحصول على إعداد معين
     */
    getSetting(path, defaultValue = null) {
        try {
            const keys = path.split('.');
            let obj = this.currentConfig;
            
            for (const key of keys) {
                if (obj && obj.hasOwnProperty(key)) {
                    obj = obj[key];
                } else {
                    return defaultValue;
                }
            }
            
            return obj;
        } catch (error) {
            console.error('❌ ConfigManager: Error getting setting:', error);
            return defaultValue;
        }
    }

    /**
     * الحصول على جميع الإعدادات
     */
    getAllConfig() {
        return JSON.parse(JSON.stringify(this.currentConfig)); // Deep copy
    }

    /**
     * تحديث جميع الإعدادات
     */
    updateAllConfig(config) {
        this.currentConfig = JSON.parse(JSON.stringify(config));
        this.saveToLocalStorage(this.currentConfig);
        console.log('✅ ConfigManager: Updated all config');
        return true;
    }

    /**
     * التحقق من تحميل الإعدادات
     */
    isLoaded() {
        return this.configLoaded;
    }

    /**
     * إنشاء ملف config.json جديد للتنزيل
     * (يمكن للمستخدم نسخه إلى مجلد التطبيق)
     */
    downloadConfigTemplate() {
        try {
            const template = {
                _comment: 'ملف الإعدادات الافتراضية - بيت الأفلام V3',
                _instructions: 'ضع هذا الملف في نفس مجلد التطبيق (index.html) للحفاظ على إعداداتك عند نسخ المجلد',
                _usage: 'يمكنك تعديل القيم حسب رغبتك، ثم حفظ الملف باسم config.json',
                ...this.currentConfig,
                _version: '3.0.0',
                _lastModified: new Date().toISOString()
            };
            
            const blob = new Blob([JSON.stringify(template, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'config.json';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            
            console.log('✅ ConfigManager: config.json template downloaded');
            alert('✅ تم تنزيل ملف config.json\n\nضع هذا الملف في نفس مجلد التطبيق للحفاظ على إعداداتك عند نسخ المجلد.');
            return true;
        } catch (error) {
            console.error('❌ ConfigManager: Error downloading template:', error);
            alert('❌ حدث خطأ أثناء تنزيل الملف');
            return false;
        }
    }
}

// إنشاء نسخة واحدة من ConfigManager (Singleton)
const configManager = new ConfigManager();

