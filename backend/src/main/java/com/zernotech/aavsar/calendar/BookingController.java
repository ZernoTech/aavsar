package com.zernotech.aavsar.calendar;

import jakarta.validation.Valid;
import java.security.Principal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("runtime")
@RequestMapping("/api/bookings")
public class BookingController {
    private final BookingService bookings;
    private final StaffService staff;
    private final InventoryService inventory;
    private final ExpenseService expenses;
    private final BookingReportService reports;

    BookingController(BookingService bookings,
                      StaffService staff,
                      InventoryService inventory,
                      ExpenseService expenses,
                      BookingReportService reports) {
        this.bookings = bookings;
        this.staff = staff;
        this.inventory = inventory;
        this.expenses = expenses;
        this.reports = reports;
    }

    @ExceptionHandler(DuplicateKeyException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    void duplicate() {}

    @GetMapping
    public Map<String, Object> list(Principal principal) {
        return bookings.list(principal);
    }

    @PostMapping("/{id}/stage")
    public void advance(Principal principal,
            @PathVariable UUID id,
            @Valid @RequestBody BookingService.Step step) {
        bookings.advance(principal, id, step);
    }

    @PutMapping("/{id}/tasks/{task}/assignment")
    public void assignTask(Principal principal,
            @PathVariable UUID id,
            @PathVariable UUID task,
            @Valid @RequestBody BookingService.Assignment assignment) {
        bookings.assignTask(principal, id, task, assignment);
    }

    @PostMapping("/{id}/tasks")
    public void createTask(Principal principal,
            @PathVariable UUID id,
            @Valid @RequestBody BookingService.Task task) {
        bookings.createTask(principal, id, task);
    }

    @PutMapping("/{id}/tasks/{task}")
    public void setTaskDone(Principal principal,
            @PathVariable UUID id,
            @PathVariable UUID task,
            @RequestParam boolean done) {
        bookings.setTaskDone(principal, id, task, done);
    }

    @PostMapping("/roles")
    public void createRole(Principal principal, @Valid @RequestBody StaffService.BusinessRole role) {
        staff.createRole(principal, role);
    }

    @PutMapping("/roles/{code}")
    public void editPermissions(Principal principal,
            @PathVariable UUID code,
            @Valid @RequestBody StaffService.PermissionEdit edit) {
        staff.editPermissions(principal, code, edit);
    }

    @GetMapping("/security")
    public Map<String, Object> security(Principal principal) {
        return staff.security(principal);
    }

    @PostMapping("/staff/{id}/sign-out")
    public void signOutStaff(Principal principal, @PathVariable UUID id) {
        staff.signOutStaff(principal, id);
    }

    @PutMapping("/staff/{id}/role")
    public void changeRole(Principal principal,
            @PathVariable UUID id,
            @Valid @RequestBody StaffService.RoleChange changes) {
        staff.changeRole(principal, id, changes);
    }

    @PostMapping("/staff/{id}/access")
    public Map<String, Object> changeAccess(Principal principal,
            @PathVariable UUID id,
            @RequestParam String action) {
        return staff.changeAccess(principal, id, action);
    }

    @PostMapping("/staff")
    public void createStaff(Principal principal, @Valid @RequestBody StaffService.Staff member) {
        staff.createStaff(principal, member);
    }

    @PutMapping("/staff/{id}")
    public void editStaff(Principal principal,
            @PathVariable UUID id,
            @Valid @RequestBody StaffService.Staff member) {
        staff.editStaff(principal, id, member);
    }

    @PutMapping("/staff/{id}/active")
    public void setActive(Principal principal, @PathVariable UUID id, @RequestParam boolean active) {
        staff.setActive(principal, id, active);
    }

    @PostMapping("/items")
    public void createItem(Principal principal, @Valid @RequestBody InventoryService.Item item) {
        inventory.createItem(principal, item);
    }

    @PostMapping("/items/{item}/details")
    public void updateDetails(Principal principal,
            @PathVariable UUID item,
            @Valid @RequestBody InventoryService.Details details) {
        inventory.updateDetails(principal, item, details);
    }

    @PostMapping("/suppliers")
    public void createSupplier(Principal principal, @Valid @RequestBody InventoryService.Supplier supplier) {
        inventory.createSupplier(principal, supplier);
    }

    @PostMapping("/{booking}/stock/{item}/recover")
    public void recover(Principal principal,
            @PathVariable UUID booking,
            @PathVariable UUID item,
            @Valid @RequestBody InventoryService.Recovery recovery) {
        inventory.recover(principal, booking, item, recovery);
    }

    @GetMapping("/receipts")
    public List<Map<String, Object>> receipts(Principal principal) {
        return inventory.receipts(principal);
    }

    @PostMapping("/items/{item}/receive")
    public void receive(Principal principal,
            @PathVariable UUID item,
            @Valid @RequestBody InventoryService.Delivery delivery) {
        inventory.receive(principal, item, delivery);
    }

    @PostMapping("/{id}/reserve")
    public void reserve(Principal principal,
            @PathVariable UUID id,
            @Valid @RequestBody InventoryService.Allocation allocation) {
        inventory.reserve(principal, id, allocation);
    }

    @PostMapping("/{id}/stock/{item}/issue")
    public void issue(Principal principal, @PathVariable UUID id, @PathVariable UUID item) {
        inventory.issue(principal, id, item);
    }

    @PostMapping("/{id}/stock/{item}/release")
    public void release(Principal principal, @PathVariable UUID id, @PathVariable UUID item) {
        inventory.release(principal, id, item);
    }

    @PostMapping("/{id}/stock/{item}/return")
    public void reconcile(Principal principal,
            @PathVariable UUID id,
            @PathVariable UUID item,
            @Valid @RequestBody InventoryService.Returns returns) {
        inventory.reconcile(principal, id, item, returns);
    }

    @PutMapping("/{id}/cost")
    public void recordCost(Principal principal,
            @PathVariable UUID id,
            @Valid @RequestBody ExpenseService.EventCost cost) {
        expenses.recordCost(principal, id, cost);
    }

    @GetMapping("/expenses")
    public List<Map<String, Object>> costedBookings(Principal principal) {
        return expenses.costedBookings(principal);
    }

    @GetMapping("/{id}/expenses")
    public List<Map<String, Object>> expenseHistory(Principal principal, @PathVariable UUID id) {
        return expenses.expenseHistory(principal, id);
    }

    @PutMapping("/{id}/expenses")
    public void saveExpenses(Principal principal,
            @PathVariable UUID id,
            @Valid @RequestBody ExpenseService.Expenses form) {
        expenses.saveExpenses(principal, id, form);
    }

    @PostMapping("/operating")
    public void addOperating(Principal principal, @Valid @RequestBody OperatingCosts.Entry entry) {
        expenses.addOperating(principal, entry);
    }

    @PutMapping("/operating/{id}/stop")
    public void stopOperating(Principal principal,
            @PathVariable UUID id,
            @RequestParam LocalDate effective) {
        expenses.stopOperating(principal, id, effective);
    }

    @GetMapping("/operating")
    public Map<String, Object> operating(Principal principal,
            @RequestParam LocalDate from,
            @RequestParam LocalDate to) {
        return reports.operating(principal, from, to);
    }

    @GetMapping("/reports")
    public Map<String, Object> runReport(Principal principal,
            @RequestParam LocalDate from,
            @RequestParam LocalDate to,
            @RequestParam(defaultValue = "false") boolean summary) {
        return reports.runReport(principal, from, to, summary);
    }
}
