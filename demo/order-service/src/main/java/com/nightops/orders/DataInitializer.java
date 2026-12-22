package com.nightops.orders;

import com.nightops.orders.model.Order;
import com.nightops.orders.model.OrderItem;
import com.nightops.orders.repository.OrderRepository;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.List;

@Configuration
public class DataInitializer {

    @Bean
    CommandLineRunner initDatabase(OrderRepository orderRepository) {
        return args -> {
            if (orderRepository.count() == 0) {
                Order o1 = new Order();
                o1.setCustomerName("Alice");
                OrderItem item1 = new OrderItem();
                item1.setProductName("Laptop");
                item1.setOrder(o1);
                o1.setItems(List.of(item1));

                Order o2 = new Order();
                o2.setCustomerName("Bob");
                o2.setItems(List.of()); // zero items

                Order o3 = new Order();
                o3.setCustomerName("Charlie");
                OrderItem item2 = new OrderItem();
                item2.setProductName("Mouse");
                item2.setOrder(o3);
                OrderItem item3 = new OrderItem();
                item3.setProductName("Keyboard");
                item3.setOrder(o3);
                o3.setItems(List.of(item2, item3)); // multiple items

                orderRepository.saveAll(List.of(o1, o2, o3));
            }
        };
    }
}
