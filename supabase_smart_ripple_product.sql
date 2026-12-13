-- Insert or Update Smart Ripple product into Supabase `products` table (Smart EA group)
-- Run this in Supabase SQL Editor.

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.products WHERE product_key = 'SMART-RIPPLE-01') THEN
        UPDATE public.products
        SET
            name = 'Smart Ripple',
            description = 'Alternating Decay Grid EA รุ่นใหม่ในกลุ่ม Smart EA ออกไม้ต่อเนื่อง 7 ไม้แบบลดระยะ 5 รูปแบบ (Geometric/Exponential/Linear/Harmonic/Fibonacci) สลับฝั่งสูงสุด 16 ขา พร้อม ProfitBank, Rescue Leg และระบบ Fixed-Dollar Smart Trim ป้องกันพอร์ตโตยั่งยืน เชื่อมต่อ 2-Way Real-Time ผ่าน eaeze.com/smart-ea',
            price_monthly = 0,
            price_quarterly = 0,
            price_lifetime = 0,
            image_url = '/assets/ripple_box.png',
            version = '1.07',
            is_active = true,
            platform = 'mt5',
            asset_class = 'gold',
            strategy = 'Smart EA',
            min_balance = 200,
            currency = 'USD',
            allow_rent = false,
            allow_ib = false,
            is_multi_port = false,
            port_count = 1
        WHERE product_key = 'SMART-RIPPLE-01';
    ELSE
        INSERT INTO public.products (
            product_key,
            name,
            description,
            price_monthly,
            price_quarterly,
            price_lifetime,
            image_url,
            version,
            is_active,
            platform,
            asset_class,
            strategy,
            min_balance,
            currency,
            allow_rent,
            allow_ib,
            is_multi_port,
            port_count
        )
        VALUES (
            'SMART-RIPPLE-01',
            'Smart Ripple',
            'Alternating Decay Grid EA รุ่นใหม่ในกลุ่ม Smart EA ออกไม้ต่อเนื่อง 7 ไม้แบบลดระยะ 5 รูปแบบ (Geometric/Exponential/Linear/Harmonic/Fibonacci) สลับฝั่งสูงสุด 16 ขา พร้อม ProfitBank, Rescue Leg และระบบ Fixed-Dollar Smart Trim ป้องกันพอร์ตโตยั่งยืน เชื่อมต่อ 2-Way Real-Time ผ่าน eaeze.com/smart-ea',
            0,
            0,
            0,
            '/assets/ripple_box.png',
            '1.07',
            true,
            'mt5',
            'gold',
            'Smart EA',
            200,
            'USD',
            false,
            false,
            false,
            1
        );
    END IF;
END $$;
