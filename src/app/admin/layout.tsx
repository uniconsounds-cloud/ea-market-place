'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';
import Link from 'next/link';
import { LayoutDashboard, Package, LogOut, Loader2, FileText, Menu, Settings, Users, Briefcase, FileCheck, Link as LinkIcon, Key, Save, Gamepad2, Activity, Crown, Sparkles, Cpu, Radio } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet";

// Sidebar Component extracted to avoid re-creation on every render
const SidebarContent = ({
    mobile = false,
    onClose,
    userEmail
}: {
    mobile?: boolean;
    onClose?: () => void;
    userEmail?: string;
}) => (
    <div className="flex flex-col h-full bg-card">
        <div className="h-16 flex items-center px-6 border-b border-border">
            <Link href="/admin" className="font-bold text-xl flex items-center gap-2" onClick={onClose}>
                <span className="bg-red-600 text-white text-xs px-2 py-1 rounded">ADMIN</span>
                Panel
            </Link>
        </div>
        <nav className="flex-1 p-4 space-y-2">
            <Link href="/admin" onClick={onClose}>
                <Button variant="ghost" className="w-full justify-start">
                    <LayoutDashboard className="mr-2 h-4 w-4" />
                    ภาพรวม
                </Button>
            </Link>

            <Link href="/admin/products" onClick={onClose}>
                <Button variant="ghost" className="w-full justify-start">
                    <Package className="mr-2 h-4 w-4" />
                    จัดการสินค้า
                </Button>
            </Link>
            <Link href="/admin/orders" onClick={onClose}>
                <Button variant="ghost" className="w-full justify-start">
                    <FileText className="mr-2 h-4 w-4" />
                    รายการสั่งซื้อ
                </Button>
            </Link>
            <Link href="/admin/users" onClick={onClose}>
                <Button variant="ghost" className="w-full justify-start">
                    <Users className="mr-2 h-4 w-4" />
                    ลูกค้า (Users)
                </Button>
            </Link>
            <Link href="/admin/brokers" onClick={onClose}>
                <Button variant="ghost" className="w-full justify-start">
                    <Briefcase className="mr-2 h-4 w-4" />
                    ระบบจัดการ Brokers
                </Button>
            </Link>
            <Link href="/admin/ib-requests" onClick={onClose}>
                <Button variant="ghost" className="w-full justify-start">
                    <FileCheck className="mr-2 h-4 w-4" />
                    คำขออนุมัติ IB
                </Button>
            </Link>
            <Link href="/admin/affiliates" onClick={onClose}>
                <Button variant="ghost" className="w-full justify-start">
                    <LinkIcon className="mr-2 h-4 w-4" />
                    ระบบแนะนำ (Affiliates)
                </Button>
            </Link>
            <Link href="/admin/licenses" onClick={onClose}>
                <Button variant="ghost" className="w-full justify-start">
                    <Key className="mr-2 h-4 w-4" />
                    จัดการลิขสิทธิ์
                </Button>
            </Link>
            {userEmail === 'juntarasate@gmail.com' && (
                <>
                    <Link href="/admin/ripple-dashboard" onClick={onClose}>
                        <Button variant="ghost" className="w-full justify-between whitespace-nowrap text-cyan-400 hover:text-cyan-300 hover:bg-cyan-950/30">
                            <span className="flex items-center truncate">
                                <Radio className="mr-2 h-4 w-4 shrink-0 text-cyan-400" />
                                แดชบอร์ด Ripple
                            </span>
                            <Crown className="h-4 w-4 shrink-0 text-amber-400 fill-amber-400/40" />
                        </Button>
                    </Link>
                    <Link href="/admin/easym-dashboard" onClick={onClose}>
                        <Button variant="ghost" className="w-full justify-between whitespace-nowrap text-blue-400 hover:text-blue-300 hover:bg-blue-950/30">
                            <span className="flex items-center truncate">
                                <Activity className="mr-2 h-4 w-4 shrink-0 text-blue-400" />
                                แดชบอร์ด EasyM
                            </span>
                            <Crown className="h-4 w-4 shrink-0 text-amber-400 fill-amber-400/40" />
                        </Button>
                    </Link>
                    <Link href="/admin/demo-challenge" onClick={onClose}>
                        <Button variant="ghost" className="w-full justify-between whitespace-nowrap text-orange-400 hover:text-orange-300 hover:bg-orange-950/30">
                            <span className="flex items-center truncate">
                                <Gamepad2 className="mr-2 h-4 w-4 shrink-0 text-orange-400" />
                                EasyM Live Tracker
                            </span>
                            <Crown className="h-4 w-4 shrink-0 text-amber-400 fill-amber-400/40" />
                        </Button>
                    </Link>
                    <Link href="/admin/test-ports" onClick={onClose}>
                        <Button variant="ghost" className="w-full justify-between whitespace-nowrap text-yellow-400 hover:text-yellow-300 hover:bg-yellow-950/30">
                            <span className="flex items-center truncate">
                                <Key className="mr-2 h-4 w-4 shrink-0 text-yellow-400" />
                                พอร์ตทดสอบพิเศษ
                            </span>
                            <Crown className="h-4 w-4 shrink-0 text-amber-400 fill-amber-400/40" />
                        </Button>
                    </Link>
                    <Link href="/admin/easym-plans" onClick={onClose}>
                        <Button variant="ghost" className="w-full justify-between whitespace-nowrap text-emerald-400 hover:text-emerald-300 hover:bg-emerald-950/30">
                            <span className="flex items-center truncate">
                                <Sparkles className="mr-2 h-4 w-4 shrink-0 text-emerald-400" />
                                แผนราคา EasyM (Private)
                            </span>
                            <Crown className="h-4 w-4 shrink-0 text-amber-400 fill-amber-400/40" />
                        </Button>
                    </Link>
                    <Link href="/admin/easym-prime-farm" onClick={onClose}>
                        <Button variant="ghost" className="w-full justify-between whitespace-nowrap text-purple-400 hover:text-purple-300 hover:bg-purple-950/30">
                            <span className="flex items-center truncate">
                                <Cpu className="mr-2 h-4 w-4 shrink-0 text-purple-400" />
                                ฟาร์ม EasyM PRIME (Lab)
                            </span>
                            <Crown className="h-4 w-4 shrink-0 text-amber-400 fill-amber-400/40" />
                        </Button>
                    </Link>
                </>
            )}
            <Link href="/admin/settings" onClick={onClose}>
                <Button variant="ghost" className="w-full justify-start">
                    <Settings className="mr-2 h-4 w-4" />
                    ตั้งค่าการชำระเงิน
                </Button>
            </Link>
        </nav>
        <div className="p-4 border-t border-border">
            <Link href="/" onClick={onClose}>
                <Button variant="outline" className="w-full">
                    <LogOut className="mr-2 h-4 w-4" /> กลับหน้าร้านค้า
                </Button>
            </Link>
        </div>
    </div>
);

export default function AdminLayout({ children }: { children: React.ReactNode }) {
    const [isAdmin, setIsAdmin] = useState(false);
    const [loading, setLoading] = useState(true);
    const [isSheetOpen, setIsSheetOpen] = useState(false);
    const [userEmail, setUserEmail] = useState<string | undefined>(undefined);
    const router = useRouter();

    useEffect(() => {
        const checkAdmin = async () => {
            const { data: { user } } = await supabase.auth.getUser();

            if (!user) {
                router.push('/login');
                return;
            }
            setUserEmail(user.email);

            const { data: profile, error } = await supabase
                .from('profiles')
                .select('role')
                .eq('id', user.id)
                .single();

            if (error || profile?.role !== 'admin') {
                alert('คุณไม่มีสิทธิ์เข้าถึงส่วนนี้ (Admin Only), Your role: ' + (profile?.role || 'unknown'));
                router.push('/');
                return;
            }

            setIsAdmin(true);
            setLoading(false);
        };

        checkAdmin();
    }, [router]);

    if (loading) {
        return (
            <div className="flex h-screen items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
        );
    }

    if (!isAdmin) return null;

    return (
        <div className="flex min-h-screen bg-background">
            {/* Desktop Sidebar */}
            <aside className="w-64 border-r border-border bg-card hidden md:flex flex-col fixed h-full z-50">
                <SidebarContent userEmail={userEmail} />
            </aside>

            {/* Mobile Header */}
            <div className="md:hidden fixed top-0 left-0 right-0 h-16 border-b border-border bg-card flex items-center px-4 z-50 justify-between">
                <div className="font-bold text-lg flex items-center gap-2">
                    <span className="bg-red-600 text-white text-[10px] px-1.5 py-0.5 rounded">ADMIN</span>
                    Panel
                </div>
                <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
                    <SheetTrigger asChild>
                        <Button variant="ghost" size="icon">
                            <Menu className="h-5 w-5" />
                        </Button>
                    </SheetTrigger>
                    <SheetContent side="left" className="p-0 w-64">
                        <SheetTitle className="sr-only">Admin Navigation</SheetTitle>
                        <SidebarContent mobile onClose={() => setIsSheetOpen(false)} userEmail={userEmail} />
                    </SheetContent>
                </Sheet>
            </div>

            {/* Main Content */}
            <div className="flex-1 md:ml-64 p-4 md:p-8 pt-20 md:pt-8 w-full min-w-0 max-w-full">
                {children}
            </div>
        </div >
    );
}
