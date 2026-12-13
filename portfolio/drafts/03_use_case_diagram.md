# 3. Use-Case Diagram

## Diagram

```plantuml
@startuml
left to right direction
actor Receptionist
actor Doctor
actor Patient
actor Administrator

rectangle "Hospital Queue Management System" {
  usecase "Register patient" as UC1
  usecase "Cancel waiting ticket" as UC2
  usecase "Call next patient" as UC3
  usecase "Start consultation" as UC4
  usecase "Complete consultation" as UC5
  usecase "Mark no-show" as UC6
  usecase "View now-serving display" as UC7
  usecase "View wait-time analytics" as UC8
  usecase "Generate synthetic data" as UC9
  usecase "Apply triage priority" as UC10
}

Receptionist --> UC1
Receptionist --> UC2
Doctor --> UC3
Doctor --> UC4
Doctor --> UC5
Doctor --> UC6
Patient --> UC7
Administrator --> UC8
Administrator --> UC9
UC1 ..> UC10 : <<include>>
UC3 ..> UC10 : <<include>>
UC6 ..> UC3 : <<extend>>
@enduml
```

## Use-Case Descriptions

### UC1: Register Patient

**Preconditions:** None.  
**Main flow:**
1. Receptionist clicks a triage button (Emergency, Urgent, or Routine).
2. System creates a Patient record and a WAITING QueueEntry.
3. System generates a unique daily ticket code (E-001, U-001, R-001, etc.).
4. System logs an ARRIVED event.
5. System displays the ticket code.

**Alternative flows:**
- A1: Network error — system shows an error banner; no state change.

**Postconditions:** Patient is in the queue with a unique ticket.

### UC3: Call Next Patient

**Preconditions:** At least one patient is WAITING; doctor is active and has no current patient.  
**Main flow:**
1. Doctor clicks "Call next".
2. System selects the highest-priority waiting patient (FR-03).
3. System atomically claims the patient for this doctor.
4. System changes status to CALLED, logs a CALLED event.
5. Display updates within 1 second via SSE.

**Alternative flows:**
- A1: Queue empty — system returns 404 with friendly message.
- A2: Doctor busy — system returns 409.

**Postconditions:** One patient is CALLED for this doctor; no other doctor can claim the same patient.
