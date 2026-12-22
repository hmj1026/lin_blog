# 專案架構文件

分層與依賴方向見 [ADR-0001](../adr/0001-use-clean-architecture.md)，由 [eslint.config.mjs](../../web/eslint.config.mjs) 執行。

---

## C4 Context Diagram

系統與外部使用者/系統的互動關係：

```mermaid
C4Context
    title Lin Blog 系統上下文圖

    Person(visitor, "訪客", "瀏覽部落格文章")
    Person(admin, "管理員", "管理文章、媒體、使用者")
    
    System(linblog, "Lin Blog", "現代化部落格系統")
    
    System_Ext(postgres, "PostgreSQL", "資料儲存")
    System_Ext(storage, "Storage", "Local/S3/R2/GCS")
    
    Rel(visitor, linblog, "瀏覽文章", "HTTPS")
    Rel(admin, linblog, "管理內容", "HTTPS")
    Rel(linblog, postgres, "讀寫資料", "TCP")
    Rel(linblog, storage, "上傳/讀取媒體", "HTTPS")
```

---

## C4 Container Diagram

系統內部的主要容器：

```mermaid
C4Container
    title Lin Blog 容器圖

    Person(user, "使用者")
    
    Container_Boundary(web, "Next.js Application") {
        Container(frontend, "Frontend", "React/Next.js", "前台頁面渲染")
        Container(admin, "Admin Panel", "React/Next.js", "後台管理介面")
        Container(api, "API Routes", "Next.js API", "RESTful API 端點")
        Container(modules, "DDD Modules", "TypeScript", "業務邏輯層")
    }
    
    ContainerDb(db, "PostgreSQL", "Database", "資料持久層")
    Container_Ext(storage, "Storage", "File Storage", "媒體檔案儲存")
    
    Rel(user, frontend, "瀏覽", "HTTPS")
    Rel(user, admin, "管理", "HTTPS")
    Rel(frontend, api, "呼叫", "Internal")
    Rel(admin, api, "呼叫", "Internal")
    Rel(api, modules, "使用", "Function Call")
    Rel(modules, db, "查詢", "Prisma")
    Rel(modules, storage, "上傳", "Storage API")
```
