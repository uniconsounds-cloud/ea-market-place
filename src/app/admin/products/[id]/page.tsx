'use client';

import { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { ArrowLeft, Upload, Loader2, Save, CreditCard, ShoppingCart, Users, CheckCircle2, Clock, Search, Trash2, Mail, Pencil, User, Key, Calendar, Zap, Package, Eye, EyeOff, Sparkles, ShieldCheck, Bot } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import Link from 'next/link';
import { Switch } from '@/components/ui/switch';
import {
    fetchStorefrontVisibilityConfig,
    isProductShownOnStore,
    saveProductStorefrontVisibility,
    sweepAndDeactivateExpiredLicenses,
    fetchLicenseAuditMap,
    recordLicenseAudit,
    resolveLicenseAuditInfo
} from '@/lib/license-audit';

// Use 'new' as a special ID for creating
export default function ProductFormPage() {
    const router = useRouter();
    const params = useParams();
    const id = params?.id as string;
    const isNew = id === 'new';

    const [activeTab, setActiveTab] = useState('overview');
    const [loading, setLoading] = useState(false);
    const [uploadingImage, setUploadingImage] = useState(false);
    const [uploadingFile, setUploadingFile] = useState(false);

    // --- Data for Overview Tab ---
    interface LicenseData {
        id: string;
        user_id: string;
        product_id: string;
        account_number: string;
        expiry_date: string | null;
        is_active: boolean;
        created_at: string;
        type?: string;
        is_ib?: boolean;
        ib_broker_name?: string;
        profiles?: {
            email: string;
            full_name: string;
            is_tester?: boolean;
        };
        audit_info?: {
            updatedAt: string | null;
            updatedBy: 'admin' | 'auto';
            label: string;
            reason: string;
        };
    }

    const [stats, setStats] = useState({
        totalRevenue: 0,
        totalSales: 0,
        activeUsers: 0
    });
    const [activeLicenses, setActiveLicenses] = useState<LicenseData[]>([]);
    const [loadingStats, setLoadingStats] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');

    // --- OTP & Flow State ---
    const [isOtpDialogOpen, setIsOtpDialogOpen] = useState(false);
    const [otpAction, setOtpAction] = useState<'delete_product' | 'edit_license' | null>(null);
    const [otpCode, setOtpCode] = useState('');
    const [generatedOtp, setGeneratedOtp] = useState('');
    const [isSendingOtp, setIsSendingOtp] = useState(false);
    const [isProcessingOtp, setIsProcessingOtp] = useState(false);

    // --- License Edit State ---
    const [isEditLicenseDialogOpen, setIsEditLicenseDialogOpen] = useState(false);
    const [editingLicense, setEditingLicense] = useState<LicenseData | null>(null);
    const [editExpiryDate, setEditExpiryDate] = useState('');
    const [editIsActive, setEditIsActive] = useState(true);

    // License UI Math
    const [expiryOption, setExpiryOption] = useState<string>("custom");
    const [customDate, setCustomDate] = useState<string>("");

    // --- Data for Edit Tab ---
    const [formData, setFormData] = useState({
        name: '',
        product_key: '',
        description: '',
        price_monthly: '',
        price_quarterly: '',
        price_lifetime: '',
        image_url: '',
        file_url: '',
        version: '1.0',
        is_active: true,
        show_on_store: true,
        platform: 'mt4',
        asset_class: 'gold',
        strategy: 'trend_following',
        min_balance: 0,
        min_balance_tolerance_pct: 25,
        allow_rent: true,
        allow_ib: true,
        is_multi_port: false,
        port_count: 1,
        currency: 'USD',
        additional_images: [] as string[]
    });

    useEffect(() => {
        if (!isNew && id) {
            fetchProduct();
            // If not new, fetch stats
            fetchStats();
        } else {
            // If new product, default to edit tab
            setActiveTab('edit');
        }
    }, [id]);

    const fetchProduct = async () => {
        const [{ data }, visibilityConfig] = await Promise.all([
            supabase.from('products').select('*').eq('id', id).single(),
            fetchStorefrontVisibilityConfig(supabase)
        ]);
        if (data) {
            let currentFileUrl = data.file_url || '';
            let resolvedIsActive = data.is_active;
            const primeStorageUrl = 'https://mfrspvzxmpksqnzcrysz.supabase.co/storage/v1/object/public/ea_files/5268_EasyM_Prime_v200_B261014_1.ex5';
            if (data.product_key === 'EZM-PRIME-V1') {
                const primeUpdates: Record<string, any> = {};
                if (currentFileUrl.startsWith('/downloads/') || !currentFileUrl) {
                    currentFileUrl = primeStorageUrl;
                    primeUpdates.file_url = primeStorageUrl;
                }
                const hasExplicitVis = typeof visibilityConfig.byProductId[data.id] === 'boolean';
                if (!hasExplicitVis && !data.is_active) {
                    resolvedIsActive = true;
                    primeUpdates.is_active = true;
                    await saveProductStorefrontVisibility(supabase, data.id, 'EZM-PRIME-V1', false);
                    visibilityConfig.byProductId[data.id] = false;
                }
                if (Object.keys(primeUpdates).length > 0) {
                    await supabase.from('products').update(primeUpdates).eq('id', id);
                }
            }

            const showOnStore = isProductShownOnStore({ ...data, is_active: resolvedIsActive }, visibilityConfig);

            setFormData({
                name: data.name,
                product_key: data.product_key || '',
                description: data.description || '',
                price_monthly: data.price_monthly,
                price_quarterly: data.price_quarterly || '',
                price_lifetime: data.price_lifetime,
                image_url: data.image_url || '',
                file_url: currentFileUrl,
                version: data.version || '1.0',
                is_active: resolvedIsActive,
                show_on_store: showOnStore,
                platform: data.platform || 'mt4',
                asset_class: data.asset_class || 'gold',
                strategy: data.strategy || 'trend_following',
                min_balance: data.min_balance || 0,
                min_balance_tolerance_pct: data.min_balance_tolerance_pct ?? 25,
                allow_rent: data.allow_rent !== false,
                allow_ib: data.allow_ib !== false,
                is_multi_port: data.is_multi_port || false,
                port_count: data.port_count || 1,
                currency: data.currency || 'USD',
                additional_images: data.additional_images || []
            });
        }
    };

    const fetchStats = async () => {
        setLoadingStats(true);
        try {
            // 0. Auto-deactivate expired licenses and get audit log
            await sweepAndDeactivateExpiredLicenses(supabase);
            const auditMap = await fetchLicenseAuditMap(supabase);

            // 1. Get Orders (Completed) for Revenue & Sales
            const { data: orders } = await supabase
                .from('orders')
                .select('user_id, amount')
                .eq('product_id', id)
                .eq('status', 'completed');

            // 2. Get Licenses
            const { data: licenses, error: licenseError } = await supabase
                .from('licenses')
                .select('*')
                .eq('product_id', id)
                .order('expiry_date', { ascending: true });

            if (licenseError) throw licenseError;

            const licensesData: LicenseData[] = [];
            const rawLicenses = licenses || [];

            // Extract User IDs from both orders and licenses
            const orderUserIds = orders?.map(o => o.user_id) || [];
            const licenseUserIds = rawLicenses.map(l => l.user_id);
            const userIds = Array.from(new Set([...orderUserIds, ...licenseUserIds])).filter(Boolean);

            let profileMap = new Map();
            let ibMap = new Map();

            if (userIds.length > 0) {
                // Fetch Profiles with is_tester
                const { data: profiles } = await supabase
                    .from('profiles')
                    .select('id, email, full_name, ib_account_number, is_tester')
                    .in('id', userIds);

                // Fetch IB Memberships
                const { data: ibMemberships } = await supabase
                    .from('ib_memberships')
                    .select('user_id, verification_data, brokers(name)')
                    .in('user_id', userIds)
                    .eq('status', 'approved');

                if (ibMemberships) {
                    ibMemberships.forEach(ib => {
                        if (!ibMap.has(ib.user_id)) ibMap.set(ib.user_id, []);
                        ibMap.get(ib.user_id).push({
                            account_number: ib.verification_data,
                            broker_name: Array.isArray((ib as any).brokers) ? (ib as any).brokers[0]?.name : (ib as any).brokers?.name || 'Customer'
                        });
                    });
                }

                if (profiles) {
                    profileMap = new Map(profiles.map(p => [p.id, p]));
                }
            }

            // Map Profiles to Licenses
            rawLicenses.forEach((l: any) => {
                const profileData = profileMap.get(l.user_id) || { email: 'Unknown', full_name: 'Unknown', ib_account_number: null, is_tester: false };
                const userIbAccounts = ibMap.get(l.user_id) || [];
                const matchedIb = userIbAccounts.find((a: any) => a.account_number === l.account_number);

                const isIbPort = Boolean(matchedIb) || (profileData.ib_account_number === l.account_number) || Boolean(l.is_ib_request) || l.type === 'ib';

                const enriched = {
                    ...l,
                    is_ib: isIbPort,
                    ib_broker_name: matchedIb ? matchedIb.broker_name : (profileData.ib_account_number === l.account_number ? 'Customer' : l.ib_broker_name),
                    profiles: profileData
                };

                licensesData.push({
                    ...enriched,
                    audit_info: resolveLicenseAuditInfo(enriched, auditMap)
                });
            });

            // Calculate REAL metrics (exclude is_tester)
            const realOrders = orders?.filter(o => {
                const p = profileMap.get(o.user_id);
                return p ? !p.is_tester : true;
            }) || [];

            const totalSales = realOrders.length;
            const totalRevenue = realOrders.reduce((sum, o) => sum + (o.amount || 0), 0);
            
            const realLicenses = licensesData.filter(l => !l.profiles?.is_tester && l.is_active);
            const activeUsers = realLicenses.length;

            setStats({ totalRevenue, totalSales, activeUsers });
            setActiveLicenses(licensesData);

        } catch (error) {
            console.error("Error fetching stats:", error);
        } finally {
            setLoadingStats(false);
        }
    };

    // ... (handleChange and handleImageUpload remain the same) ...
    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        try {
            if (!e.target.files || e.target.files.length === 0) return;
            setUploadingImage(true);
            const file = e.target.files[0];
            const fileExt = file.name.split('.').pop();
            const fileName = `${Math.random()}.${fileExt}`;
            const filePath = `products/${fileName}`;

            const { error: uploadError } = await supabase.storage.from('products').upload(filePath, file);
            if (uploadError) throw uploadError;

            const { data } = supabase.storage.from('products').getPublicUrl(filePath);
            setFormData(prev => ({ ...prev, image_url: data.publicUrl }));
            alert('อัพโหลดรูปภาพสำเร็จ!');
        } catch (error: any) {
            alert('Error uploading image: ' + error.message);
        } finally {
            setUploadingImage(false);
        }
    };

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        try {
            if (!e.target.files || e.target.files.length === 0) return;
            setUploadingFile(true);
            const file = e.target.files[0];
            const randomPrefix = Math.floor(1000 + Math.random() * 9000);
            // Sanitize filename: replace spaces, parentheses, and other invalid chars with underscores
            const safeFileName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
            const fileName = `${randomPrefix}_${safeFileName}`;
            const filePath = `${fileName}`;

            const { error: uploadError } = await supabase.storage.from('ea_files').upload(filePath, file);
            if (uploadError) throw uploadError;

            const { data } = supabase.storage.from('ea_files').getPublicUrl(filePath);
            setFormData(prev => ({ ...prev, file_url: data.publicUrl }));

            // Immediately persist to database if editing existing product
            if (!isNew && id) {
                const { error: dbErr } = await supabase.from('products').update({ file_url: data.publicUrl }).eq('id', id);
                if (dbErr) {
                    console.error('Error auto-updating product file_url:', dbErr);
                }
            }

            alert('อัพโหลดไฟล์ EA และบันทึกลงระบบ Supabase สำเร็จเรียบร้อย!');
        } catch (error: any) {
            alert('Error uploading file: ' + error.message);
        } finally {
            setUploadingFile(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        try {
            const parsedMinBalance = parseFloat(formData.min_balance as unknown as string) || 0;
            const parsedTolerancePct = Math.min(90, Math.max(0, parseFloat(formData.min_balance_tolerance_pct as unknown as string) || 0));
            if (parsedMinBalance <= 0) {
                alert('กรุณาระบุทุนขั้นต่ำ (Min Balance) ให้มากกว่า 0 หรือตั้งค่าให้ถูกต้อง');
                setLoading(false);
                return;
            }

            const payload = {
                name: formData.name.trim(),
                product_key: formData.product_key?.trim() || null,
                description: formData.description.trim(),
                price_monthly: parseFloat(formData.price_monthly as unknown as string),
                price_quarterly: formData.price_quarterly ? parseFloat(formData.price_quarterly as unknown as string) : null,
                price_lifetime: parseFloat(formData.price_lifetime as unknown as string),
                image_url: formData.image_url.trim(),
                file_url: formData.file_url.trim(),
                version: formData.version.trim(),
                is_active: formData.is_active,
                platform: formData.platform,
                strategy: formData.strategy,
                min_balance: parsedMinBalance,
                min_balance_tolerance_pct: parsedTolerancePct,
                allow_rent: formData.allow_rent,
                allow_ib: formData.allow_ib,
                is_multi_port: formData.is_multi_port,
                port_count: formData.is_multi_port ? Math.min(Math.max(parseInt(formData.port_count as unknown as string) || 1, 1), 10) : 1,
                currency: formData.currency?.trim() || 'USD',
                asset_class: formData.asset_class,
                additional_images: formData.additional_images.map(img => img.trim())
            };

            let error;
            let savedProductId = id;
            if (isNew) {
                const { data: insertedData, error: insertError } = await supabase
                    .from('products')
                    .insert([payload])
                    .select('id')
                    .single();
                error = insertError;
                if (insertedData?.id) {
                    savedProductId = insertedData.id;
                }
            } else {
                const { error: updateError } = await supabase.from('products').update(payload).eq('id', id);
                error = updateError;
            }

            if (error) throw error;

            if (savedProductId && savedProductId !== 'new') {
                await saveProductStorefrontVisibility(
                    supabase,
                    savedProductId,
                    formData.product_key?.trim() || null,
                    Boolean(formData.show_on_store)
                );
            }

            alert('บันทึกข้อมูลสำเร็จ!');
            router.push('/admin/products');
            router.refresh();
        } catch (error: any) {
            alert('Error saving product: ' + error.message);
        } finally {
            setLoading(false);
        }
    };

    const calculateDaysRemaining = (expiryDate: string | null, type: string, isIbPort: boolean) => {
        if (!isIbPort && type === 'lifetime') return 999;
        if (!expiryDate) return 0;
        const expiry = new Date(expiryDate);
        const now = new Date();
        const diffTime = expiry.getTime() - now.getTime();
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        return diffDays;
    };

    const filteredLicenses = activeLicenses.filter(license => {
        const query = searchQuery.toLowerCase();
        const portMatch = license.account_number.toLowerCase().includes(query);
        const nameMatch = (license.profiles?.full_name || '').toLowerCase().includes(query);
        const emailMatch = (license.profiles?.email || '').toLowerCase().includes(query);
        return portMatch || nameMatch || emailMatch;
    });

    // --- OTP Handlers ---
    const handleInitiateOtp = async (action: 'delete_product' | 'edit_license') => {
        setIsSendingOtp(true);
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user || !user.email) {
                alert('ไม่พบข้อมูลอีเมลของแอดมิน');
                return;
            }

            let actionText = '';
            let targetName = '';

            if (action === 'delete_product') {
                if (stats.activeUsers > 0) {
                    alert(`ไม่สามารถลบสินค้าได้!\\n\\nยังมีลูกค้าที่กำลังใช้งานสินค้านี้อยู่ (${stats.activeUsers} พอร์ต)\\nกรุณาปิดสถานะ Active ของทุกลูกค้าให้ครบก่อนทำการลบสินค้าครับ`);
                    setIsSendingOtp(false);
                    return;
                }
                actionText = 'การลบสินค้า';
                targetName = `สินค้า: ${formData.name || id}`;
            } else if (action === 'edit_license') {
                if (editingLicense?.is_active && !editIsActive) {
                    actionText = 'ปิดการใช้งานรูท/พอร์ต (Inactive)';
                } else if (!editingLicense?.is_active && editIsActive) {
                    actionText = 'เปิดการใช้งานรูท/พอร์ต (Active)';
                } else {
                    actionText = 'การแก้ไขข้อมูล License';
                }
                targetName = `License พอร์ต ${editingLicense?.account_number} ของคุณ ${editingLicense?.profiles?.full_name || 'ไม่ระบุชื่อ'} `;
            }

            const res = await fetch('/api/admin/send-delete-otp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: user.email, productId: id, actionText, targetName })
            });

            const result = await res.json();
            if (res.ok) {
                setGeneratedOtp(result.otp);
                setOtpAction(action);
                setIsOtpDialogOpen(true);

                // Close the license dialog if we were in it so OTP dialog is clearer
                if (action === 'edit_license') {
                    setIsEditLicenseDialogOpen(false);
                }

                if (result.devMode) {
                    alert(`[DEV MODE] ⚠️ ยังไม่ได้ตั้งค่าระบบส่งอีเมล\n\nรหัส OTP จำลองสำหรับทดสอบคือ: ${result.otp} `);
                }
            } else {
                alert('ส่งขอ OTP ล้มเหลว: ' + result.error);
            }
        } catch (err: any) {
            alert('เกิดข้อผิดพลาดในการส่งรหัส: ' + err.message);
        } finally {
            setIsSendingOtp(false);
        }
    };

    const handleConfirmOtp = async () => {
        if (!otpCode || otpCode.trim() !== generatedOtp) {
            alert('รหัส OTP ไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง');
            return;
        }

        setIsProcessingOtp(true);
        if (otpAction === 'delete_product') {
            await executeDeleteProduct();
        } else if (otpAction === 'edit_license') {
            await executeEditLicense();
        }
        setIsProcessingOtp(false);
    };

    const executeDeleteProduct = async () => {
        try {
            const { error } = await supabase.from('products').delete().eq('id', id);
            if (error) throw error;

            alert('ลบสินค้าและข้อมูลเรียบร้อยแล้ว');
            setIsOtpDialogOpen(false);
            router.push('/admin/products');
            router.refresh();
        } catch (error: any) {
            alert('ลบไม่สำเร็จ: ' + error.message);
        }
    };

    const executeEditLicense = async () => {
        if (!editingLicense) return;

        try {
            let finalExpiryDate: Date | null = null;
            const now = new Date();
            // Base date for extension: if current license is still unexpired, extend from current expiry_date; if expired, extend from today
            const existingExp = editingLicense.expiry_date ? new Date(editingLicense.expiry_date) : null;
            const baseDate = (existingExp && existingExp > now) ? new Date(existingExp) : new Date(now);

            const isPureLifetime = !editingLicense.is_ib && editingLicense.type === 'lifetime';

            if (!isPureLifetime) {
                if (expiryOption === "1month") {
                    baseDate.setMonth(baseDate.getMonth() + 1);
                    finalExpiryDate = baseDate;
                } else if (expiryOption === "2months") {
                    baseDate.setDate(baseDate.getDate() + 60);
                    finalExpiryDate = baseDate;
                } else if (expiryOption === "3months") {
                    baseDate.setMonth(baseDate.getMonth() + 3);
                    finalExpiryDate = baseDate;
                } else if (expiryOption === "6months") {
                    baseDate.setMonth(baseDate.getMonth() + 6);
                    finalExpiryDate = baseDate;
                } else if (expiryOption === "1year") {
                    baseDate.setFullYear(baseDate.getFullYear() + 1);
                    finalExpiryDate = baseDate;
                } else if (expiryOption === "custom" && customDate) {
                    finalExpiryDate = new Date(customDate);
                } else if (editExpiryDate) {
                    finalExpiryDate = new Date(editExpiryDate);
                }
            }

            const { error } = await supabase
                .from('licenses')
                .update({
                    ...(finalExpiryDate ? { expiry_date: finalExpiryDate.toISOString() } : {}),
                    is_active: editIsActive
                })
                .eq('id', editingLicense.id);

            if (error) throw error;

            await recordLicenseAudit(
                supabase,
                [editingLicense.id],
                'admin',
                editIsActive ? 'แอดมินเปิดสิทธิ์/ต่ออายุการใช้งาน' : 'แอดมินปิดสิทธิ์การใช้งาน'
            );

            alert('อัพเดทสิทธิ์การใช้งานพอร์ตเรียบร้อยแล้ว');

            // Clean up States
            setIsOtpDialogOpen(false);
            setOtpCode('');
            setOtpAction(null);
            setIsEditLicenseDialogOpen(false);
            setEditingLicense(null);

            // Resync specific user stats (soft refresh)
            fetchStats();
        } catch (error: any) {
            alert('เกิดข้อผิดพลาดในการอัพเดท: ' + error.message);
        }
    };

    const handleEditLicense = (license: LicenseData) => {
        setEditingLicense(license);
        setEditIsActive(license.is_active);
        if (license.expiry_date) {
            const date = new Date(license.expiry_date);
            setEditExpiryDate(date.toISOString().split('T')[0]);
            setCustomDate(date.toISOString().split('T')[0]);
            setExpiryOption('custom');
        } else {
            setEditExpiryDate('');
            setCustomDate('');
            setExpiryOption('custom');
        }
        setIsEditLicenseDialogOpen(true);
    };

    const formatDate = (dateString: string) => {
        return new Date(dateString).toLocaleDateString('th-TH', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    };

    return (
        <div className="max-w-5xl mx-auto space-y-8 animate-in fade-in duration-500">
            {/* Header */}
            <div className="flex items-center gap-4">
                <Link href="/admin/products">
                    <Button variant="ghost" size="icon">
                        <ArrowLeft className="h-4 w-4" />
                    </Button>
                </Link>
                <div>
                    <h1 className="text-3xl font-bold">
                        {isNew ? 'เพิ่มสินค้าใหม่' : formData.name || 'Loading...'}
                    </h1>
                    {!isNew && <p className="text-muted-foreground text-sm">จัดการข้อมูลและดูสถิติสินค้า</p>}
                </div>
            </div>

            {isNew ? (
                // If creating new, just show the form directly (no tabs needed really, but kept simple)
                <div className="bg-card p-8 rounded-xl border border-border">
                    <EditForm
                        formData={formData}
                        setFormData={setFormData}
                        handleChange={handleChange}
                        handleImageUpload={handleImageUpload}
                        handleFileUpload={handleFileUpload}
                        handleSubmit={handleSubmit}
                        loading={loading}
                        uploadingImage={uploadingImage}
                        uploadingFile={uploadingFile}
                    />
                </div>
            ) : (
                <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
                    <TabsList className="grid w-full md:w-[400px] grid-cols-2">
                        <TabsTrigger value="overview">ภาพรวม & ผู้ใช้ (Overview)</TabsTrigger>
                        <TabsTrigger value="edit">แก้ไขสินค้า (Edit)</TabsTrigger>
                    </TabsList>

                    {/* --- TAB 1: OVERVIEW --- */}
                    <TabsContent value="overview" className="space-y-6 mt-6">
                        {/* Stats Cards */}
                        <div className="grid gap-4 md:grid-cols-3">
                            <Card className="bg-gradient-to-br from-card to-card/50 border-green-500/20 shadow-lg shadow-green-500/5">
                                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                    <CardTitle className="text-sm font-medium text-muted-foreground">รายได้รวม (Total Revenue)</CardTitle>
                                    <CreditCard className="h-4 w-4 text-green-500" />
                                </CardHeader>
                                <CardContent>
                                    <div className="text-2xl font-bold">฿{stats.totalRevenue.toLocaleString()}</div>
                                </CardContent>
                            </Card>
                            <Card className="bg-gradient-to-br from-card to-card/50 border-blue-500/20 shadow-lg shadow-blue-500/5">
                                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                    <CardTitle className="text-sm font-medium text-muted-foreground">ยอดขาย (Sales)</CardTitle>
                                    <ShoppingCart className="h-4 w-4 text-blue-500" />
                                </CardHeader>
                                <CardContent>
                                    <div className="text-2xl font-bold">{stats.totalSales}</div>
                                </CardContent>
                            </Card>
                            <Card className="bg-gradient-to-br from-card to-card/50 border-orange-500/20 shadow-lg shadow-orange-500/5">
                                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                    <CardTitle className="text-sm font-medium text-muted-foreground">ผู้ใช้งาน (Active Users)</CardTitle>
                                    <Users className="h-4 w-4 text-orange-500" />
                                </CardHeader>
                                <CardContent>
                                    <div className="text-2xl font-bold">{stats.activeUsers}</div>
                                </CardContent>
                            </Card>
                        </div>

                        {/* Licenses Table */}
                        <div className="rounded-xl border bg-card text-card-foreground shadow-sm">
                            <div className="p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 border-b">
                                <div className="space-y-1.5">
                                    <h3 className="font-semibold leading-none tracking-tight">Product Licenses (รายการสิทธิ์การใช้งาน)</h3>
                                    <p className="text-sm text-muted-foreground">รายชื่อลูกค้าและสถานะพอร์ตการลงทุนทั้งหมด</p>
                                </div>
                                <div className="relative w-full md:w-72">
                                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                                    <Input
                                        type="search"
                                        placeholder="ค้นหา พอร์ต, ชื่อ, หรือ อีเมล..."
                                        className="pl-8"
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                    />
                                </div>
                            </div>
                            <div className="p-0 overflow-x-auto">
                                <table className="w-full text-sm text-left">
                                    <thead className="bg-muted/50 text-muted-foreground uppercase text-xs">
                                        <tr>
                                            <th className="px-6 py-4 font-medium">ลูกค้า (User)</th>
                                            <th className="px-6 py-4 font-medium">Account / Port</th>
                                            <th className="px-6 py-4 font-medium">วันหมดอายุ (Expiry)</th>
                                            <th className="px-6 py-4 font-medium text-center">สถานะ</th>
                                            <th className="px-6 py-4 font-medium">แก้ไขสิทธิ์ล่าสุด / แก้ไขโดย</th>
                                            <th className="px-6 py-4 font-medium string-center w-[80px]"></th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border/50">
                                        {loadingStats ? (
                                            <tr>
                                                <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">
                                                    <Loader2 className="animate-spin h-6 w-6 mx-auto mb-2" />
                                                    กำลังโหลดข้อมูล...
                                                </td>
                                            </tr>
                                        ) : filteredLicenses.length > 0 ? (
                                            filteredLicenses.map((license) => {
                                                const daysRemaining = calculateDaysRemaining(license.expiry_date, license.type || '', license.is_ib || false);
                                                const isExpiringSoon = daysRemaining <= 7 && daysRemaining > 0;
                                                const isExpired = (!license.is_ib && license.type === 'lifetime') ? false : daysRemaining <= 0;

                                                return (
                                                    <tr key={license.id} className="hover:bg-muted/30 transition-colors">
                                                        <td className="px-6 py-4">
                                                            <div className="font-medium text-foreground">
                                                                {license.profiles?.full_name || 'Unknown'}
                                                            </div>
                                                            <div className="text-xs text-muted-foreground">
                                                                {license.profiles?.email || license.user_id}
                                                            </div>
                                                        </td>
                                                        <td className="px-6 py-4">
                                                            <div className="font-mono bg-muted/50 px-2 py-1 rounded w-fit text-xs">
                                                                {license.account_number}
                                                            </div>
                                                            <div className="flex flex-wrap gap-1 mt-1">
                                                                {license.type === 'pro' && (
                                                                    <span className="inline-block px-1.5 py-0.5 text-[10px] bg-purple-500/15 text-purple-400 rounded font-bold border border-purple-500/30">
                                                                        Prime Trial / Pro
                                                                    </span>
                                                                )}
                                                                {license.is_ib && (
                                                                    <span className="inline-block px-1.5 py-0.5 text-[10px] bg-blue-100 text-blue-800 rounded font-bold border border-blue-200 uppercase tracking-wide">
                                                                        IB {license.ib_broker_name || 'Customer'}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className="px-6 py-4">
                                                            <div className={`flex items-center gap-2 ${isExpiringSoon ? 'text-orange-500 font-bold' : isExpired ? 'text-red-500' : ''}`}>
                                                                <Clock className="w-3 h-3" />
                                                                {(!license.is_ib && license.type === 'lifetime') ? (
                                                                    'ตลอดชีพ'
                                                                ) : license.expiry_date ? (
                                                                    <>
                                                                        {new Date(license.expiry_date).toLocaleDateString('th-TH')}
                                                                        <span className="text-xs opacity-70">
                                                                            ({isExpired ? 'หมดอายุ' : `เหลือ ${daysRemaining} วัน`})
                                                                        </span>
                                                                    </>
                                                                ) : '-'}
                                                            </div>
                                                        </td>
                                                        <td className="px-6 py-4 text-center">
                                                            {license.is_active ? (
                                                                <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-green-500/10 text-green-500">
                                                                    <CheckCircle2 className="w-3 h-3 mr-1" /> Active
                                                                </span>
                                                            ) : (
                                                                <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-red-500/10 text-red-500">
                                                                    Inactive
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="px-6 py-4">
                                                            <div className="text-xs font-medium text-foreground">
                                                                {license.audit_info?.updatedAt ? formatDate(license.audit_info.updatedAt) : '-'}
                                                            </div>
                                                            <div className="mt-1">
                                                                {license.audit_info?.updatedBy === 'auto' ? (
                                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30">
                                                                        <Bot className="w-2.5 h-2.5" /> อัตโนมัติ
                                                                    </span>
                                                                ) : (
                                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">
                                                                        <ShieldCheck className="w-2.5 h-2.5" /> แอดมิน
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className="px-6 py-4 text-center">
                                                            <Button variant="ghost" size="icon" onClick={() => handleEditLicense(license)} title="แก้ไข License">
                                                                <Pencil className="w-4 h-4" />
                                                            </Button>
                                                        </td>
                                                    </tr>
                                                );
                                            })
                                        ) : (
                                            <tr>
                                                <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">
                                                    {searchQuery ? 'ไม่พบข้อมูลที่ตรงกับการค้นหา' : 'ยังไม่มีลูกค้าใช้งานสินค้านี้'}
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </TabsContent>

                    {/* --- TAB 2: EDIT FORM --- */}
                    <TabsContent value="edit" className="mt-6">
                        <div className="bg-card p-8 rounded-xl border border-border">
                            <EditForm
                                formData={formData}
                                setFormData={setFormData}
                                handleChange={handleChange}
                                handleImageUpload={handleImageUpload}
                                handleFileUpload={handleFileUpload}
                                handleSubmit={handleSubmit}
                                loading={loading}
                                uploadingImage={uploadingImage}
                                uploadingFile={uploadingFile}
                            />

                            {!isNew && (
                                <div className="mt-12 pt-8 border-t border-red-500/20">
                                    <div className={`flex items-center justify-between p-4 rounded-lg border ${stats.activeUsers > 0 ? 'bg-muted/50 border-border opacity-70' : 'bg-red-500/5 border-red-500/20'}`}>
                                        <div className="space-y-1">
                                            <h4 className={`font-semibold flex items-center gap-2 ${stats.activeUsers > 0 ? 'text-muted-foreground' : 'text-red-500'}`}>
                                                <Trash2 className="h-4 w-4" /> เขตอันตราย (Danger Zone)
                                            </h4>
                                            <p className="text-sm text-muted-foreground">
                                                {stats.activeUsers > 0
                                                    ? `ไม่สามารถลบสินค้าได้ เนื่องจากยังมีลูกค้าเปิดใช้งานอยู่ ${stats.activeUsers} พอร์ต (ต้องปิดทั้งหมดก่อน)`
                                                    : 'การลบสินค้าจะลบข้อมูลประวัติการทำรายการและใบอนุญาตทั้งหมดที่เชื่อมโยงกับสินค้านี้'}
                                            </p>
                                        </div>
                                        <Button
                                            variant={stats.activeUsers > 0 ? "outline" : "destructive"}
                                            onClick={() => handleInitiateOtp('delete_product')}
                                            disabled={isSendingOtp || uploadingImage || uploadingFile || stats.activeUsers > 0}
                                        >
                                            {isSendingOtp && otpAction === 'delete_product' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
                                            {isSendingOtp && otpAction === 'delete_product' ? 'กำลังส่งรหัสผ่าน...' : 'ลบสินค้านี้'}
                                        </Button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </TabsContent>
                </Tabs>
            )}

            {/* OTP Confirmation Dialog */}
            <Dialog open={isOtpDialogOpen} onOpenChange={setIsOtpDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle className={`flex items-center gap-2 ${otpAction === 'delete_product' ? 'text-red-500' : 'text-primary'}`}>
                            {otpAction === 'delete_product' ? <Trash2 className="h-5 w-5" /> : <Save className="h-5 w-5" />}
                            {otpAction === 'delete_product' ? 'ยืนยันการลบสินค้า' : 'ยืนยันการอัพเดท License'}
                        </DialogTitle>
                        <DialogDescription className="space-y-4 pt-4">
                            <div className="flex items-start gap-4 p-4 bg-muted/50 rounded-lg">
                                <Mail className="h-8 w-8 text-primary shrink-0 mt-1" />
                                <div>
                                    <h4 className="font-medium text-foreground">ระบบได้ส่งรหัส OTP 6 หลักไปที่อีเมลแอดมินของคุณแล้ว</h4>
                                    <p className="text-sm mt-1">กรุณานำรหัสจากอีเมลมากรอกเพื่อยืนยันรายการ (ป้องกันความผิดพลาด)</p>
                                </div>
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="otp">รหัส OTP 6 หลัก</Label>
                                <Input
                                    id="otp"
                                    type="text"
                                    maxLength={6}
                                    placeholder="XXXXXX"
                                    className="text-center text-xl tracking-[0.5em] font-mono h-14"
                                    value={otpCode}
                                    onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, ''))}
                                />
                            </div>
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="mt-4">
                        <Button variant="outline" onClick={() => setIsOtpDialogOpen(false)} disabled={isProcessingOtp}>
                            ยกเลิก
                        </Button>
                        <Button
                            variant={otpAction === 'delete_product' ? 'destructive' : 'default'}
                            onClick={handleConfirmOtp}
                            disabled={isProcessingOtp || otpCode.length !== 6}
                        >
                            {isProcessingOtp ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                            ยืนยัน
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* License Edit Dialog */}
            <Dialog open={isEditLicenseDialogOpen} onOpenChange={setIsEditLicenseDialogOpen}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <Key className="w-5 h-5 text-primary" /> จัดการสิทธิ์การใช้งาน
                        </DialogTitle>
                    </DialogHeader>

                    {editingLicense && (
                        <div className="space-y-6 my-4">
                            {/* Read-only Data */}
                            <div className="bg-muted p-4 rounded-lg space-y-3 text-sm">
                                <div className="flex gap-2 items-start">
                                    <User className="w-4 h-4 mt-0.5 text-muted-foreground shrink-0" />
                                    <div>
                                        <div className="font-bold">{editingLicense.profiles?.full_name || 'ผู้ใช้งาน'}</div>
                                        <div className="text-muted-foreground">{editingLicense.profiles?.email}</div>
                                    </div>
                                </div>
                                <div className="flex gap-2 items-center">
                                    <Package className="w-4 h-4 text-muted-foreground shrink-0" />
                                    <div>
                                        <strong>{formData.name}</strong>
                                        <span className="text-muted-foreground ml-2">({editingLicense.type})</span>
                                    </div>
                                </div>
                                <div className="flex gap-2 items-center">
                                    <Key className="w-4 h-4 text-muted-foreground shrink-0" />
                                    <div>
                                        พอร์ตหมายเลข: <strong className="font-mono">{editingLicense.account_number}</strong>
                                    </div>
                                </div>
                            </div>

                            {/* Editable Fields */}
                            <div className="space-y-4">
                                <div className="flex items-center justify-between border rounded-lg p-3">
                                    <div className="space-y-0.5">
                                        <Label>สถานะการใช้งาน (Active Target)</Label>
                                        <p className="text-xs text-muted-foreground">เปิด/ปิด สิทธิ์การใช้ EA พอร์ตนี้</p>
                                    </div>
                                    <Switch checked={editIsActive} onCheckedChange={setEditIsActive} />
                                </div>

                                {(editingLicense.is_ib || editingLicense.type !== 'lifetime') ? (
                                    <div className="space-y-3 pt-2 border-t border-border">
                                        <Label className="flex items-center gap-2 text-cyan-400 font-bold">
                                            <Zap className="w-4 h-4" /> ขยายเวลา / ปรับอายุสิทธิ์การใช้งาน
                                        </Label>
                                        <div className="grid grid-cols-3 gap-2">
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={expiryOption === "1month" ? "default" : "outline"}
                                                className={expiryOption === "1month" ? "bg-primary text-primary-foreground" : "text-foreground"}
                                                onClick={() => { setExpiryOption("1month"); setEditIsActive(true); }}
                                            >
                                                +1 เดือน
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={expiryOption === "2months" ? "default" : "outline"}
                                                className={expiryOption === "2months" ? "bg-primary text-primary-foreground" : "text-foreground"}
                                                onClick={() => { setExpiryOption("2months"); setEditIsActive(true); }}
                                            >
                                                +2 เดือน (60 วัน)
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={expiryOption === "3months" ? "default" : "outline"}
                                                className={expiryOption === "3months" ? "bg-primary text-primary-foreground" : "text-foreground"}
                                                onClick={() => { setExpiryOption("3months"); setEditIsActive(true); }}
                                            >
                                                +3 เดือน
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={expiryOption === "6months" ? "default" : "outline"}
                                                className={expiryOption === "6months" ? "bg-primary text-primary-foreground" : "text-foreground"}
                                                onClick={() => { setExpiryOption("6months"); setEditIsActive(true); }}
                                            >
                                                +6 เดือน
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={expiryOption === "1year" ? "default" : "outline"}
                                                className={expiryOption === "1year" ? "bg-primary text-primary-foreground" : "text-foreground"}
                                                onClick={() => { setExpiryOption("1year"); setEditIsActive(true); }}
                                            >
                                                +1 ปี
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={expiryOption === "custom" ? "default" : "outline"}
                                                className={expiryOption === "custom" ? "bg-primary text-primary-foreground" : "text-foreground"}
                                                onClick={() => setExpiryOption("custom")}
                                            >
                                                กำหนดเอง
                                            </Button>
                                        </div>

                                        {expiryOption === "custom" && (
                                            <div className="pt-2">
                                                <Label htmlFor="customDate" className="text-muted-foreground text-xs mb-1.5 block">เลือกวันที่หมดอายุ</Label>
                                                <div className="relative">
                                                    <Input
                                                        id="customDate"
                                                        type="date"
                                                        value={customDate}
                                                        onChange={(e) => {
                                                            setCustomDate(e.target.value);
                                                            setEditExpiryDate(e.target.value);
                                                            if (new Date(e.target.value) > new Date()) {
                                                                setEditIsActive(true);
                                                            }
                                                        }}
                                                        className="pl-9"
                                                        required={expiryOption === "custom"}
                                                    />
                                                    <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                                </div>
                                            </div>
                                        )}
                                        <p className="text-xs text-muted-foreground">
                                            วันหมดอายุเดิม: {editingLicense.expiry_date ? formatDate(editingLicense.expiry_date) : '-'}
                                            <span className="block text-[11px] text-cyan-400/80 mt-0.5">
                                                * เมื่อเลือกปุ่มขยายเวลา ระบบจะเปิดสถานะ Active ให้อัตโนมัติ (นับต่อจากวันหมดอายุเดิม หรือนับจากวันนี้หากหมดอายุแล้ว)
                                            </span>
                                        </p>
                                    </div>
                                ) : (
                                    <div className="text-center p-3 border border-orange-200 bg-orange-50 text-orange-800 rounded-lg text-sm">
                                        สิทธิ์การใช้งานแบบตลอดชีพ ไม่ต้องตั้งวันหมดอายุ
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setIsEditLicenseDialogOpen(false)} disabled={isSendingOtp}>
                            ยกเลิก
                        </Button>
                        <Button onClick={() => handleInitiateOtp('edit_license')} disabled={isSendingOtp}>
                            {isSendingOtp && otpAction === 'edit_license' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                            {isSendingOtp && otpAction === 'edit_license' ? 'กำลังส่ง OTP...' : 'บันทึกด้วย OTP'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}

// Extracted Form Component for cleanliness
function EditForm({ formData, setFormData, handleChange, handleImageUpload, handleFileUpload, handleSubmit, loading, uploadingImage, uploadingFile }: any) {
    return (
        <form onSubmit={handleSubmit} className="space-y-6">

            {/* Image Upload Block (Main + 3 Additional) */}
            <div className="space-y-4">
                <label className="text-sm font-medium">รูปภาพสินค้า (สูงสุด 4 รูป)</label>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                    {/* Main Image */}
                    <div className="space-y-2">
                        <ImageUploadSlot 
                            label="ปก (Main)" 
                            url={formData.image_url} 
                            onUpload={(url: string) => setFormData((p: any) => ({ ...p, image_url: url }))}
                            uploading={uploadingImage}
                        />
                    </div>
                    
                    {/* Additional Images */}
                    {[0, 1, 2].map((index) => (
                        <div key={index} className="space-y-2">
                            <ImageUploadSlot 
                                key={index}
                                label={`รูปที่ ${index + 2}`} 
                                url={formData.additional_images[index]} 
                                onUpload={(url: string) => {
                                    const newImages = [...formData.additional_images];
                                    newImages[index] = url;
                                    setFormData((p: any) => ({ ...p, additional_images: newImages }));
                                }}
                                uploading={uploadingImage}
                            />
                        </div>
                    ))}
                </div>
                <p className="text-[10px] text-muted-foreground italic">
                    * คลิกที่กรอบสี่เหลี่ยมเพื่ออัปโหลดไฟล์รูปภาพ ระบบจะทำการจัดเก็บและผูก URL ให้อัตโนมัติ
                </p>
            </div>

            {/* File Upload Block */}
            <div className="space-y-2">
                <div className="flex items-center justify-between">
                    <label className="text-sm font-medium">ไฟล์ EA (.ex4, .ex5, .zip)</label>
                    {formData.file_url ? (
                        formData.file_url.includes('supabase.co') ? (
                            <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium flex items-center gap-1.5">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                ☁️ จัดเก็บบน Supabase Storage แล้ว
                            </span>
                        ) : (
                            <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20 font-medium">
                                ⚠️ โฟลเดอร์เครื่อง {formData.file_url} (ควรอัปโหลดเข้า Supabase Storage)
                            </span>
                        )
                    ) : (
                        <span className="text-xs text-muted-foreground">ยังไม่มีไฟล์</span>
                    )}
                </div>
                <div className="flex items-center gap-4">
                    <div className="flex-1">
                        <div className="flex items-center gap-2 mb-2">
                            <Input
                                name="file_url"
                                value={formData.file_url}
                                onChange={handleChange}
                                placeholder="https://...supabase.co/storage/v1/object/public/ea_files/..."
                                className="bg-background font-mono text-xs text-muted-foreground"
                            />
                        </div>
                        <input
                            type="file"
                            accept=".ex4,.ex5,.zip,.rar"
                            id="file-upload"
                            className="hidden"
                            onChange={handleFileUpload}
                            disabled={uploadingFile}
                        />
                        <label htmlFor="file-upload">
                            <div className="inline-flex items-center justify-center rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 bg-primary text-primary-foreground hover:bg-primary/90 h-10 px-4 py-2 cursor-pointer w-full">
                                {uploadingFile ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                                {uploadingFile ? 'กำลังอัพโหลดเข้า Supabase Storage...' : 'อัพโหลดไฟล์ EA ใหม่เข้า Supabase Storage'}
                            </div>
                        </label>
                        <p className="text-xs text-muted-foreground mt-2">
                            ไฟล์ EA ที่ลูกค้าจะได้รับสิทธิ์ดาวน์โหลดผ่านหน้าแดชบอร์ดและประวัติการสั่งซื้อ
                        </p>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                    <label className="text-sm font-medium">ชื่อ EA</label>
                    <Input
                        name="name"
                        value={formData.name}
                        onChange={handleChange}
                        required
                        placeholder="Ex. Gold Scalper Pro"
                    />
                </div>
                <div className="space-y-2">
                    <label className="text-sm font-medium">Product Key (สำหรับ EA)</label>
                    <Input
                        name="product_key"
                        value={formData.product_key}
                        onChange={handleChange}
                        placeholder="Ex. GOLD-EA-V1"
                        className="font-mono"
                    />
                    <p className="text-[10px] text-muted-foreground">ใช้ใส่ในโค้ด EA (ถ้าว่างไว้จะใช้ UUID)</p>
                </div>
            </div>

            <div className="space-y-6 p-6 bg-muted/20 rounded-lg border border-border/50">
                <h3 className="text-lg font-semibold">ข้อมูลจำเพาะ (Specifications)</h3>

                {/* Platform Radio Group */}
                <div className="space-y-3">
                    <Label>Platform (แพลตฟอร์ม)</Label>
                    <RadioGroup
                        value={formData.platform}
                        onValueChange={(value) => setFormData((prev: any) => ({ ...prev, platform: value }))}
                        className="flex space-x-4"
                    >
                        <div className="flex items-center space-x-2">
                            <RadioGroupItem value="mt4" id="mt4" />
                            <Label htmlFor="mt4" className="cursor-pointer">MetaTrader 4 (MT4)</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                            <RadioGroupItem value="mt5" id="mt5" />
                            <Label htmlFor="mt5" className="cursor-pointer">MetaTrader 5 (MT5)</Label>
                        </div>
                    </RadioGroup>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Asset Class Select */}
                    <div className="space-y-2">
                        <Label>Asset Class (สินทรัพย์ที่เทรด)</Label>
                        <Select
                            value={formData.asset_class}
                            onValueChange={(value) => setFormData((prev: any) => ({ ...prev, asset_class: value }))}
                        >
                            <SelectTrigger>
                                <SelectValue placeholder="เลือกสินทรัพย์" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="gold">Gold (XAUUSD)</SelectItem>
                                <SelectItem value="silver">Silver (XAGUSD)</SelectItem>
                                <SelectItem value="currency">Forex Currency Pairs</SelectItem>
                                <SelectItem value="crypto">Cryptocurency</SelectItem>
                                <SelectItem value="indices">Indices</SelectItem>
                                <SelectItem value="commodities">Commodities</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    {/* Strategy Select */}
                    <div className="space-y-2">
                        <Label>Strategy (กลยุทธ์)</Label>
                        <Select
                            value={formData.strategy}
                            onValueChange={(value) => setFormData((prev: any) => ({ ...prev, strategy: value }))}
                        >
                            <SelectTrigger>
                                <SelectValue placeholder="เลือกกลยุทธ์" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="scalping">Scalping (ทำกำไรระยะสั้น)</SelectItem>
                                <SelectItem value="trend_following">Trend Following (ตามเทรนด์)</SelectItem>
                                <SelectItem value="grid">Grid System (แก้ไม้)</SelectItem>
                                <SelectItem value="martingale">Martingale (เบิ้ลไม้)</SelectItem>
                                <SelectItem value="hedging">Hedging</SelectItem>
                                <SelectItem value="swing_trading">Swing Trading</SelectItem>
                                <SelectItem value="day_trading">Day Trading</SelectItem>
                                <SelectItem value="news_trading">News Trading (ชนข่าว)</SelectItem>
                                <SelectItem value="arbitrage">Arbitrage</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </div>
            </div>

            <div className="space-y-2">
                <label className="text-sm font-medium">รายละเอียด</label>
                <textarea
                    name="description"
                    value={formData.description}
                    onChange={handleChange}
                    rows={4}
                    className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                    placeholder="รายละเอียดของระบบ..."
                />
            </div>

            <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2">
                    <label className="text-sm font-medium">ราคา (รายเดือน) ฿</label>
                    <Input
                        type="number"
                        name="price_monthly"
                        value={formData.price_monthly}
                        onChange={handleChange}
                        required
                    />
                </div>
                <div className="space-y-2">
                    <label className="text-sm font-medium">ราคา (3 เดือน) ฿</label>
                    <Input
                        type="number"
                        name="price_quarterly"
                        value={formData.price_quarterly}
                        onChange={handleChange}
                    />
                </div>
                <div className="space-y-2">
                    <label className="text-sm font-medium">ราคา (ถาวร) ฿</label>
                    <Input
                        type="number"
                        name="price_lifetime"
                        value={formData.price_lifetime}
                        onChange={handleChange}
                        required
                    />
                </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                    <label className="text-sm font-medium">Version</label>
                    <Input
                        name="version"
                        value={formData.version}
                        onChange={handleChange}
                    />
                </div>
                <div className="space-y-2">
                    <label className="text-sm font-medium">ขั้นต่ำพอร์ตที่แสดงให้ลูกค้า (Min Balance) $</label>
                    <Input
                        type="number"
                        name="min_balance"
                        value={formData.min_balance}
                        onChange={handleChange}
                        placeholder="Ex. 200"
                    />
                    <div className="grid grid-cols-2 gap-2 pt-1">
                        <div>
                            <label className="text-xs font-medium text-muted-foreground">ผ่อนผันทุนต่ำกว่าเกณฑ์ได้ (%)</label>
                            <Input
                                type="number"
                                min={0}
                                max={90}
                                step={1}
                                name="min_balance_tolerance_pct"
                                value={formData.min_balance_tolerance_pct}
                                onChange={handleChange}
                                placeholder="25"
                            />
                        </div>
                        <div>
                            <label className="text-xs font-medium text-muted-foreground">ทุนขั้นต่ำที่ระบบยอมรับได้ ($)</label>
                            <Input
                                type="number"
                                min={0}
                                step="any"
                                value={
                                    Number(formData.min_balance) > 0
                                        ? Number((Number(formData.min_balance) * (1 - Math.min(90, Math.max(0, Number(formData.min_balance_tolerance_pct) || 0)) / 100)).toFixed(2))
                                        : 0
                                }
                                onChange={(e) => {
                                    const minB = Number(formData.min_balance) || 0;
                                    const acc = Math.max(0, parseFloat(e.target.value) || 0);
                                    if (minB > 0) {
                                        const pct = Math.min(90, Math.max(0, ((minB - acc) / minB) * 100));
                                        setFormData((p: any) => ({ ...p, min_balance_tolerance_pct: Number(pct.toFixed(2)) }));
                                    }
                                }}
                                placeholder="150"
                            />
                        </div>
                    </div>
                    {Number(formData.min_balance) > 0 && (
                        <p className="text-[11px] text-emerald-500 font-medium">
                            * แจ้งลูกค้า ${Number(formData.min_balance).toLocaleString()} แต่ EA ยอมให้ทำงานต่อได้ถึง ${Number((Number(formData.min_balance) * (1 - Math.min(90, Math.max(0, Number(formData.min_balance_tolerance_pct) || 0)) / 100)).toFixed(2)).toLocaleString()} (ผ่อนผัน {Number(formData.min_balance_tolerance_pct) || 0}%)
                        </p>
                    )}
                    <div className="flex bg-muted/30 rounded-lg p-1 border mt-2">
                        <button
                            type="button"
                            onClick={() => setFormData((p: any) => ({ ...p, currency: 'USD' }))}
                            className={`flex-1 py-1.5 text-xs font-bold rounded-md transition-all ${formData.currency === 'USD' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/50'}`}
                        >
                            USD
                        </button>
                        <button
                            type="button"
                            onClick={() => setFormData((p: any) => ({ ...p, currency: 'USC' }))}
                            className={`flex-1 py-1.5 text-xs font-bold rounded-md transition-all ${formData.currency === 'USC' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/50'}`}
                        >
                            USC (Cent)
                        </button>
                    </div>
                    {formData.currency === 'USC' && (
                        <p className="text-[10px] text-orange-600 mt-1 font-medium italic">
                            * ตรวจสอบทุนพอร์ตเซนต์ที่ {(Number(formData.min_balance) * 100).toLocaleString()} USC
                        </p>
                    )}
                    {formData.is_multi_port && formData.min_balance > 0 && (
                        <div className="text-xs text-muted-foreground mt-2 bg-muted/50 p-2.5 rounded-md border border-border/80">
                            <span className="font-semibold block mb-1 text-foreground flex items-center gap-1.5"><Zap className="w-3.5 h-3.5"/> สถานะคำนวณ Multi-Port</span>
                            <div className="grid grid-cols-[100px_1fr] gap-0.5">
                                <span className="text-muted-foreground">ต่อพอร์ต:</span>
                                <span className="font-medium text-foreground">${Number(formData.min_balance).toLocaleString()}</span>
                                
                                <span className="text-muted-foreground">จำนวน:</span>
                                <span>{formData.port_count} พอร์ต</span>
                                
                                <span className="font-semibold mt-1 pt-1 border-t text-primary">รวมทั้งหมด:</span>
                                <span className="font-bold text-primary mt-1 pt-1 border-t">${(Number(formData.min_balance) * Number(formData.port_count)).toLocaleString()}</span>
                            </div>
                        </div>
                    )}
                </div>
                <div className="space-y-3 col-span-2 md:col-span-1 border p-4 rounded-xl bg-card shadow-sm">
                    <label className="text-sm font-semibold flex items-center gap-2">สถานะการใช้งาน, การแสดงหน้าร้าน & ช่องทางการขาย</label>
                    <div className="flex flex-col gap-3.5 mt-2">
                        {/* 1. System Active / Inactive */}
                        <div className={`p-3 rounded-lg border transition-colors ${formData.is_active ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-red-500/10 border-red-500/30'}`}>
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <CheckCircle2 className={`w-4 h-4 shrink-0 ${formData.is_active ? 'text-emerald-400' : 'text-red-400'}`} />
                                    <span className="text-sm font-semibold text-foreground">
                                        อนุญาตให้ใช้งานสินค้านี้ ({formData.is_active ? 'Active' : 'Inactive'})
                                    </span>
                                </div>
                                <Switch
                                    checked={formData.is_active}
                                    onCheckedChange={(val) => setFormData((p: any) => ({ ...p, is_active: val }))}
                                />
                            </div>
                            <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                                {formData.is_active
                                    ? 'เปิดให้พอร์ตที่มีสิทธิ์สามารถรัน EA และยืนยันลิขสิทธิ์ผ่าน API ได้ตามปกติ'
                                    : 'ระงับการใช้งานระบบชั่วคราว (พอร์ตของสินค้านี้จะไม่สามารถยืนยันสิทธิ์ได้)'}
                            </p>
                        </div>

                        {/* 2. Storefront Visibility (Show on Website) */}
                        <div className={`p-3 rounded-lg border transition-colors ${formData.show_on_store ? 'bg-sky-500/10 border-sky-500/30' : 'bg-amber-500/10 border-amber-500/30'}`}>
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    {formData.show_on_store ? (
                                        <Eye className="w-4 h-4 shrink-0 text-sky-400" />
                                    ) : (
                                        <EyeOff className="w-4 h-4 shrink-0 text-amber-400" />
                                    )}
                                    <span className="text-sm font-semibold text-foreground">
                                        แสดงสินค้าที่หน้าสินค้าของเว็บฯ ({formData.show_on_store ? 'แสดงหน้าร้าน' : 'ซ่อนจากหน้าร้าน'})
                                    </span>
                                </div>
                                <Switch
                                    checked={Boolean(formData.show_on_store)}
                                    onCheckedChange={(val) => setFormData((p: any) => ({ ...p, show_on_store: val }))}
                                    disabled={!formData.is_active}
                                />
                            </div>
                            <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                                {formData.show_on_store
                                    ? 'แสดงสินค้าในหน้าแรกและหน้ารวมสินค้าของเว็บไซต์ ให้ลูกค้าทั่วไปกดดูและสั่งซื้อได้'
                                    : 'ซ่อนจากหน้าเว็บไซต์สาธารณะ (เหมาะสำหรับสินค้าเฉพาะกลุ่มหรือแคมเปญอัปเกรด เช่น EasyM Prime โดยที่ลูกค้ายังใช้งานและต่ออายุในแดชบอร์ดได้)'}
                            </p>
                        </div>

                        {/* 3. Sales Channels */}
                        <div className="space-y-2.5 pt-2 border-t border-border/60">
                            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">
                                ช่องทางการจำหน่าย / ต่ออายุ
                            </span>
                            <div className="flex items-center justify-between gap-2">
                                <div>
                                    <span className="text-sm font-medium block">อนุญาตให้เช่า / ซื้อขาด / ต่ออายุแบบชำระเงิน</span>
                                    <span className="text-[11px] text-muted-foreground">เปิดให้ลูกค้าเลือกแพ็กเกจ รายเดือน / 3 เดือน / ถาวร และแนบสลิปได้</span>
                                </div>
                                <Switch
                                    checked={formData.allow_rent}
                                    onCheckedChange={(val) => setFormData((p: any) => ({ ...p, allow_rent: val }))}
                                    disabled={!formData.is_active}
                                />
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1">
                                <div>
                                    <span className="text-sm font-medium block">อนุญาตให้สมัครใช้งานผ่านสิทธิ์ IB ฟรี</span>
                                    <span className="text-[11px] text-muted-foreground">เปิดให้ลูกค้าที่มีพอร์ตภายใต้ IB ขอรับสิทธิ์ใช้งานฟรี</span>
                                </div>
                                <Switch
                                    checked={formData.allow_ib}
                                    onCheckedChange={(val) => setFormData((p: any) => ({ ...p, allow_ib: val }))}
                                    disabled={!formData.is_active}
                                />
                            </div>
                        </div>

                        {/* Special Note for EasyM Prime */}
                        {formData.product_key === 'EZM-PRIME-V1' && (
                            <div className="p-3 rounded-lg bg-purple-500/10 border border-purple-500/30 text-xs space-y-1.5">
                                <div className="font-bold text-purple-300 flex items-center gap-1.5">
                                    <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
                                    โหมดแคมเปญ EasyM Prime (ทดลองฟรี 2 เดือน)
                                </div>
                                <ul className="text-[11px] text-muted-foreground space-y-1 list-disc list-inside leading-relaxed">
                                    <li>แนะนำให้ตั้ง <strong>อนุญาตให้ใช้งาน = Active</strong> และ <strong>แสดงหน้าเว็บ = ปิด (ซ่อน)</strong></li>
                                    <li>เปิด <strong>อนุญาตให้เช่า/ซื้อขาด = เปิด</strong> เพื่อให้ลูกค้าที่ครบกำหนด 2 เดือน สามารถกดปุ่ม <strong>&quot;ต่ออายุ&quot;</strong> ในแดชบอร์ดเพื่อเลือกชำระเงินต่อเองได้ทันที</li>
                                    <li>เมื่อครบ 60 วัน ระบบจะปรับพอร์ตเป็น <strong>Inactive อัตโนมัติ</strong> หรือแอดมินสามารถกดขยายเวลา (+1 เดือน / +2 เดือน / กำหนดเอง) ให้รายบุคคลได้ที่หน้าจัดการลิขสิทธิ์</li>
                                </ul>
                            </div>
                        )}

                        <div className="flex flex-col gap-2 pt-2 border-t border-border/60 mt-1">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-medium">เปิดโหมด Multi-Port (1 สั่งซื้อ = หลายพอร์ต)</span>
                                <Switch checked={formData.is_multi_port} onCheckedChange={(val) => setFormData((p: any) => ({ ...p, is_multi_port: val }))} />
                            </div>
                            {formData.is_multi_port && (
                                <div className="pl-2 pr-2 pt-1">
                                    <label className="text-xs text-muted-foreground block mb-1">จำนวนพอร์ตที่จะลดรวบยอดอนุมัติ (สูงสุด 10)</label>
                                    <Input 
                                        type="number" 
                                        min="1" 
                                        max="10" 
                                        name="port_count"
                                        value={formData.port_count} 
                                        onChange={handleChange}
                                        className="h-8 max-w-[120px]"
                                    />
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            <Button type="submit" className="w-full" disabled={loading || uploadingImage || uploadingFile}>
                {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                บันทึกข้อมูล
            </Button>
        </form>
    );
}

// Sub-component for individual image upload slot
function ImageUploadSlot({ label, url, onUpload, uploading }: any) {
    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        try {
            if (!e.target.files || e.target.files.length === 0) return;
            const file = e.target.files[0];
            const fileExt = file.name.split('.').pop();
            const fileName = `${Math.random()}.${fileExt}`;
            const filePath = `products/${fileName}`;

            // We need access to supabase object. Since this is outside EditForm's parent, 
            // but defined in the same file, it should be fine if we pass supabase or use it directly if it's in scope.
            // In this file, supabase is imported at the top.
            const { error: uploadError } = await supabase.storage.from('products').upload(filePath, file);
            if (uploadError) throw uploadError;

            const { data } = supabase.storage.from('products').getPublicUrl(filePath);
            onUpload(data.publicUrl);
        } catch (error: any) {
            alert('Error uploading image: ' + error.message);
        }
    };

    const id = `image-upload-${label.replace(/\s+/g, '-')}`;

    return (
        <div className="space-y-2">
            <div className="h-24 w-full bg-gray-800 rounded-lg flex items-center justify-center overflow-hidden border border-dashed border-gray-600 relative group">
                {url ? (
                    <>
                        <img src={url} alt={label} className="h-full w-full object-cover" />
                        <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                            <label htmlFor={id} className="cursor-pointer p-2 hover:text-primary">
                                <Upload className="h-5 w-5" />
                            </label>
                        </div>
                    </>
                ) : (
                    <label htmlFor={id} className="cursor-pointer flex flex-col items-center gap-1 text-muted-foreground hover:text-primary transition-colors">
                        <Upload className="h-5 w-5" />
                        <span className="text-[10px]">{label}</span>
                    </label>
                )}
            </div>
            <input
                type="file"
                accept="image/*"
                id={id}
                className="hidden"
                onChange={handleFileChange}
                disabled={uploading}
            />
        </div>
    );
}
