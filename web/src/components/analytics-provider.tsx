"use client";

import { publicEnv } from "@/env.public";
import { isStaffBrowser, markTrackingLoaded } from "@/lib/tracking-marker";
import { startReaderActions } from "@/lib/reader-actions";
import { useEffect, useState } from "react";
import { GoogleAnalytics, GoogleTagManager } from "@next/third-parties/google";
import Script from "next/script";

/** 只在瀏覽器掛載（見 AnalyticsLoader），可直接讀取瀏覽器標記。 */
export function AnalyticsProvider() {
  const [staff] = useState(isStaffBrowser);
  return staff ? null : <TrackingScripts />;
}

function TrackingScripts() {
  const { NEXT_PUBLIC_GA_ID: ga, NEXT_PUBLIC_GTM_ID: gtm, NEXT_PUBLIC_FB_PIXEL_ID: pixel } = publicEnv;
  // 有任何追蹤腳本會載入時留下標記，個資頁據此整頁重新載入
  useEffect(() => {
    if (ga || gtm || pixel) markTrackingLoaded();
  }, [ga, gtm, pixel]);
  // 子元件的 effect 先執行，此時 GoogleAnalytics 已放入 gtag 的設定
  useEffect(() => {
    if (ga || gtm) startReaderActions({ ga: Boolean(ga), gtm: Boolean(gtm) });
  }, [ga, gtm]);

  return (
    <>
      {publicEnv.NEXT_PUBLIC_GA_ID && <GoogleAnalytics gaId={publicEnv.NEXT_PUBLIC_GA_ID} />}
      {publicEnv.NEXT_PUBLIC_GTM_ID && <GoogleTagManager gtmId={publicEnv.NEXT_PUBLIC_GTM_ID} />}
      {publicEnv.NEXT_PUBLIC_FB_PIXEL_ID && <FacebookPixel pixelId={publicEnv.NEXT_PUBLIC_FB_PIXEL_ID} />}
    </>
  );
}

function FacebookPixel({ pixelId }: { pixelId: string }) {
  return (
    <>
      <Script
        id="fb-pixel"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: `
            !function(f,b,e,v,n,t,s)
            {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
            n.callMethod.apply(n,arguments):n.queue.push(arguments)};
            if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
            n.queue=[];t=b.createElement(e);t.async=!0;
            t.src=v;s=b.getElementsByTagName(e)[0];
            s.parentNode.insertBefore(t,s)}(window, document,'script',
            'https://connect.facebook.net/en_US/fbevents.js');
            fbq('init', '${pixelId}');
            fbq('track', 'PageView');
          `,
        }}
      />
    </>
  );
}
