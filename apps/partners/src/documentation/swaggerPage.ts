export const swaggerPage = `<!doctype html>
<html lang="en">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Slide Partners API</title>
        <link rel="stylesheet" href="/v1/docs/swagger-ui.css">
        <style>body { margin: 0; }</style>
    </head>
    <body>
        <div id="swagger-ui"></div>
        <script src="/v1/docs/swagger-ui-bundle.js"></script>
        <script>
            SwaggerUIBundle({
                url: '/v1/openapi.json',
                dom_id: '#swagger-ui',
                deepLinking: true,
                filter: true,
                persistAuthorization: false,
                validatorUrl: null,
            })
        </script>
    </body>
</html>
`
