package com.nightops.orders.service;

import com.nightops.orders.model.Order;
import com.nightops.orders.repository.OrderRepository;
import org.springframework.stereotype.Service;
import java.util.List;

@Service
public class OrderService {
    private final OrderRepository repository;

    public OrderService(OrderRepository repository) {
        this.repository = repository;
    }

    public List<Order> findAllOrders() {
        List<Order> orders = repository.findAll();
        // N+1 issue: access items for each order in loop
        for (Order order : orders) {
            order.getItems().size();
        }
        return orders;
    }
}
