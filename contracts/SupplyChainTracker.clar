(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-PRODUCT-NOT-FOUND u101)
(define-constant ERR-INVALID-STAGE-NAME u102)
(define-constant ERR-INVALID-LOCATION u103)
(define-constant ERR-INVALID-DETAILS u104)
(define-constant ERR-STAGE-ALREADY-EXISTS u105)
(define-constant ERR-INVALID-TIMESTAMP u106)
(define-constant ERR-INVALID-STAGE-ID u107)
(define-constant ERR-MAX-STAGES-EXCEEDED u108)
(define-constant ERR-INVALID-STATUS u109)
(define-constant ERR-INVALID-PARTY u110)

(define-data-var stage-counter uint u0)
(define-data-var max-stages uint u10000)
(define-data-var authority-contract (optional principal) none)

(define-map product-journey
  { product-id: (string-ascii 64), stage-id: uint }
  { 
    stage-name: (string-ascii 100), 
    responsible-party: principal, 
    location: (string-ascii 100), 
    timestamp: uint, 
    details: (string-ascii 500), 
    status: (string-ascii 20)
  }
)

(define-map product-stage-count
  { product-id: (string-ascii 64) }
  { count: uint }
)

(define-map stage-updates
  { product-id: (string-ascii 64), stage-id: uint }
  {
    update-stage-name: (string-ascii 100),
    update-location: (string-ascii 100),
    update-details: (string-ascii 500),
    update-timestamp: uint,
    updater: principal
  }
)

(define-read-only (get-stage-details (product-id (string-ascii 64)) (stage-id uint))
  (map-get? product-journey { product-id: product-id, stage-id: stage-id })
)

(define-read-only (get-stage-count (product-id (string-ascii 64)))
  (default-to { count: u0 } (map-get? product-stage-count { product-id: product-id }))
)

(define-read-only (get-stage-updates (product-id (string-ascii 64)) (stage-id uint))
  (map-get? stage-updates { product-id: product-id, stage-id: stage-id })
)

(define-private (validate-stage-name (name (string-ascii 100)))
  (if (and (> (len name) u0) (<= (len name) u100))
      (ok true)
      (err ERR-INVALID-STAGE-NAME))
)

(define-private (validate-location (loc (string-ascii 100)))
  (if (and (> (len loc) u0) (<= (len loc) u100))
      (ok true)
      (err ERR-INVALID-LOCATION))
)

(define-private (validate-details (details (string-ascii 500)))
  (if (<= (len details) u500)
      (ok true)
      (err ERR-INVALID-DETAILS))
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
      (ok true)
      (err ERR-INVALID-TIMESTAMP))
)

(define-private (validate-status (status (string-ascii 20)))
  (if (or (is-eq status "pending") (is-eq status "completed") (is-eq status "verified"))
      (ok true)
      (err ERR-INVALID-STATUS))
)

(define-private (validate-party (party principal))
  (if (not (is-eq party 'SP000000000000000000002Q6VF78))
      (ok true)
      (err ERR-INVALID-PARTY))
)

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (try! (validate-party contract-principal))
    (asserts! (is-none (var-get authority-contract)) (err ERR-NOT-AUTHORIZED))
    (var-set authority-contract (some contract-principal))
    (ok true)
  )
)

(define-public (add-stage 
  (product-id (string-ascii 64)) 
  (stage-name (string-ascii 100)) 
  (location (string-ascii 100)) 
  (details (string-ascii 500))
  (status (string-ascii 20)))
  (let
    (
      (current-stage-id (var-get stage-counter))
      (current-stage-count (get count (get-stage-count product-id)))
    )
    (asserts! (is-some (contract-call? .ProductRegistry get-product-details product-id)) (err ERR-PRODUCT-NOT-FOUND))
    (try! (validate-stage-name stage-name))
    (try! (validate-location location))
    (try! (validate-details details))
    (try! (validate-status status))
    (try! (validate-party tx-sender))
    (asserts! (< current-stage-count (var-get max-stages)) (err ERR-MAX-STAGES-EXCEEDED))
    (asserts! (is-none (map-get? product-journey { product-id: product-id, stage-id: current-stage-count })) (err ERR-STAGE-ALREADY-EXISTS))
    (map-set product-journey
      { product-id: product-id, stage-id: current-stage-count }
      { 
        stage-name: stage-name, 
        responsible-party: tx-sender, 
        location: location, 
        timestamp: block-height, 
        details: details, 
        status: status
      }
    )
    (map-set product-stage-count { product-id: product-id } { count: (+ current-stage-count u1) })
    (var-set stage-counter (+ current-stage-id u1))
    (print { event: "stage-added", product-id: product-id, stage-id: current-stage-count })
    (ok current-stage-count)
  )
)

(define-public (update-stage
  (product-id (string-ascii 64))
  (stage-id uint)
  (new-stage-name (string-ascii 100))
  (new-location (string-ascii 100))
  (new-details (string-ascii 500))
  (new-status (string-ascii 20)))
  (let
    (
      (stage (map-get? product-journey { product-id: product-id, stage-id: stage-id }))
    )
    (match stage
      s
        (begin
          (asserts! (is-eq (get responsible-party s) tx-sender) (err ERR-NOT-AUTHORIZED))
          (try! (validate-stage-name new-stage-name))
          (try! (validate-location new-location))
          (try! (validate-details new-details))
          (try! (validate-status new-status))
          (map-set product-journey
            { product-id: product-id, stage-id: stage-id }
            {
              stage-name: new-stage-name,
              responsible-party: (get responsible-party s),
              location: new-location,
              timestamp: block-height,
              details: new-details,
              status: new-status
            }
          )
          (map-set stage-updates
            { product-id: product-id, stage-id: stage-id }
            {
              update-stage-name: new-stage-name,
              update-location: new-location,
              update-details: new-details,
              update-timestamp: block-height,
              updater: tx-sender
            }
          )
          (print { event: "stage-updated", product-id: product-id, stage-id: stage-id })
          (ok true)
        )
      (err ERR-INVALID-STAGE-ID)
    )
  )
)

(define-public (set-max-stages (new-max uint))
  (begin
    (asserts! (> new-max u0) (err ERR-INVALID-STAGE-ID))
    (asserts! (is-some (var-get authority-contract)) (err ERR-NOT-AUTHORIZED))
    (var-set max-stages new-max)
    (ok true)
  )
)