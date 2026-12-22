---
id: api-reference
slug: /api-reference
title: API reference
---

# API reference

Slide Partners API · Version 0.1.0

Public application contracts.

[Getting started](./getting-started.md) · [Download OpenAPI JSON](pathname:///v1/docs/openapi.json)

## Base URL

- https://api.example.com/v1

## Authentication

### partnerApiKey

Header: X-Api-Key.

Partner management key.

## PATCH /apps/{appId}

Update an application

Provide at least one field.

Operation ID: patchPartnerApplication.

Authentication: [partnerApiKey](#authentication).

Tags: Applications.

### Parameters

#### path: appId (required)

```json
{
  "type": "string"
}
```

#### query: preview (optional)

```json
{
  "type": "boolean"
}
```

#### header: X-Request-Id (optional)

Request identifier.

```json
{
  "type": "string"
}
```

### Request body

Required.

Application fields.

#### application/json

```json
{}
```

### Responses

#### HTTP 200 — Success

##### Header: Cache-Control

Response caching.

```json
{
  "const": "no-store"
}
```

##### application/json

```json
{
  "type": "object"
}
```

#### HTTP 400 — Invalid request

##### application/json

```json
{
  "$ref": "#/components/schemas/ApiError"
}
```

## Shared schemas

Response schema references resolve to the definitions below.

### ApiError

```json
{
  "type": "object",
  "properties": {
    "message": {
      "type": "string"
    }
  }
}
```
